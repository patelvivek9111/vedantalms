const crypto = require('crypto');
const mongoose = require('mongoose');
const { SAML, ValidateInResponseTo } = require('@node-saml/node-saml');
const Account = require('../../models/account.model');
const AuthenticationProvider = require('../../models/authenticationProvider.model');
const User = require('../../models/user.model');
const Pseudonym = require('../../models/pseudonym.model');
const { ensureAccountMembership } = require('./accountMembership.service');
const { getCacheService } = require('../cache');
const { acquireLock } = require('../distributedLock.service');
const { runWithTenant, withTenantFilter } = require('../../utils/tenantContext');

/** A sign-in started here must come back within this time. */
const REQUEST_TTL_MS = 10 * 60 * 1000;
const CLOCK_SKEW_MS = 2 * 60 * 1000;

const EMAIL_ATTRIBUTES = [
  'email',
  'mail',
  'emailAddress',
  'urn:oid:0.9.2342.19200300.100.1.3',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
];

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** The school's signing certificate(s): one string, or a list while the school changes over. */
function signingCertificates(settings) {
  return [].concat(settings?.certificate || []).filter((c) => typeof c === 'string' && c.trim());
}

/** Without these a sign-in reply cannot be checked, so SAML stays off. Returns a message or null. */
function samlSettingsProblem(settings) {
  if (!settings?.ssoUrl || !settings?.entityId) return 'SAML settings require entityId and ssoUrl';
  if (!signingCertificates(settings).length) {
    return "SAML settings require the school's signing certificate";
  }
  return null;
}

/**
 * Remembers the sign-ins started here, per provider, so a reply is accepted only for one of them
 * and only once. The lock makes "only once" hold when two copies arrive together.
 */
function requestStore(providerId) {
  const cache = getCacheService();
  const keyFor = (id) => `saml:request:${providerId}:${id}`;
  return {
    async saveAsync(id, value) {
      await cache.set(keyFor(id), value, REQUEST_TTL_MS / 1000);
      return { value, createdAt: Date.now() };
    },
    getAsync: (id) => cache.get(keyFor(id)),
    async removeAsync(id) {
      if (!id) return null;
      await cache.del(keyFor(id));
      return id;
    },
    async consumeAsync(id) {
      const value = await cache.get(keyFor(id));
      if (!value || !(await acquireLock(keyFor(id), REQUEST_TTL_MS))) return null;
      await cache.del(keyFor(id));
      return value;
    },
  };
}

function samlClient(provider, acsUrl) {
  const s = provider.settings;
  return new SAML({
    callbackUrl: acsUrl,
    entryPoint: s.ssoUrl,
    issuer: s.spEntityId || s.entityId,
    audience: s.spEntityId || s.entityId,
    // entityId doubles as our own name when spEntityId is not set, so it only names the school then.
    idpIssuer: s.spEntityId ? s.entityId : false,
    idpCert: signingCertificates(s),
    // Schools sign the whole reply or only the assertion inside it. With both false the library
    // still requires one of the two signatures; it never accepts an unsigned assertion.
    wantAuthnResponseSigned: false,
    wantAssertionsSigned: false,
    // Each reply must use up a sign-in started here, which also stops a reply being used twice.
    validateInResponseTo: ValidateInResponseTo.always,
    rejectReplayedAssertions: false,
    requestIdExpirationPeriodMs: REQUEST_TTL_MS,
    cacheProvider: requestStore(provider._id),
    acceptedClockSkewMs: CLOCK_SKEW_MS,
    identifierFormat: null,
    disableRequestedAuthnContext: true,
  });
}

function identityFromProfile(profile) {
  const nameId = String(profile.nameID || '').trim();
  const attribute = EMAIL_ATTRIBUTES.map((name) => profile[name]).find(Boolean);
  const email = [].concat(attribute || (nameId.includes('@') ? nameId : ''))[0];
  return { nameId, email: String(email).toLowerCase().trim() };
}

/**
 * The provider names its own school. Every school can sign in through the one shared address, where
 * the host alone would always resolve to the default school.
 */
async function loadSamlProvider(providerId) {
  const provider = mongoose.isValidObjectId(providerId)
    ? await AuthenticationProvider.findOne({ _id: providerId, authType: 'saml', workflowState: 'active' })
    : null;
  const school =
    provider && (await Account.exists({ _id: provider.rootAccountId, workflowState: 'active' }));
  if (!school) throw httpError(404, 'SAML provider not found');
  const problem = samlSettingsProblem(provider.settings);
  if (problem) throw httpError(400, problem);
  return provider;
}

async function beginSamlLogin({ providerId, acsUrl }) {
  const provider = await loadSamlProvider(providerId);
  const redirectUrl = await samlClient(provider, acsUrl).getAuthorizeUrlAsync('', {});
  return { redirectUrl };
}

async function completeSamlLogin({ providerId, acsUrl, SAMLResponse }) {
  if (!SAMLResponse || typeof SAMLResponse !== 'string') {
    throw httpError(400, 'SAMLResponse is required');
  }
  const provider = await loadSamlProvider(providerId);

  let profile;
  try {
    ({ profile } = await samlClient(provider, acsUrl).validatePostResponseAsync({ SAMLResponse }));
  } catch (err) {
    console.warn('[auth] SAML sign-in refused', { providerId: String(provider._id), reason: err.message });
    throw httpError(400, 'Your school sign-in could not be confirmed. Please try again from the login page.');
  }
  return runWithTenant({ rootAccountId: provider.rootAccountId, accountId: provider.rootAccountId }, () =>
    signInVerifiedUser(provider, profile || {})
  );
}

/** Ties the school's id for this person to their login id, which most people already have. */
async function linkLoginId({ user, provider, uniqueId, externalId }) {
  const rootAccountId = provider.rootAccountId;
  const link = { externalId, authenticationProviderId: provider._id };
  const existing = await Pseudonym.findOne({ rootAccountId, uniqueId });
  if (!existing) {
    await Pseudonym.create({ userId: user._id, rootAccountId, uniqueId, workflowState: 'active', ...link });
  } else if (!existing.externalId && String(existing.userId) === String(user._id)) {
    await Pseudonym.updateOne({ _id: existing._id, externalId: null }, { $set: link });
  }
}

async function signInVerifiedUser(provider, profile) {
  const { nameId, email } = identityFromProfile(profile);
  if (!nameId && !email) {
    const err = new Error('Could not parse NameID/email from SAML assertion');
    err.status = 400;
    throw err;
  }

  const tenantId = provider.rootAccountId;
  const externalId = nameId || email;
  let pseudonym = await Pseudonym.findOne({
    rootAccountId: tenantId,
    authenticationProviderId: provider._id,
    externalId,
  });

  let user;
  if (pseudonym) {
    user = await User.findById(pseudonym.userId);
  } else {
    user = email ? await User.findOne(withTenantFilter({ email }, tenantId)) : null;
    if (!user && provider.jitProvisioning) {
      user = await User.create({
        firstName: 'SAML',
        lastName: 'User',
        email: email || `${externalId.replace(/[^a-z0-9]/gi, '')}@sso.local`,
        password: crypto.randomBytes(24).toString('hex') + 'Aa1!',
        role: 'student',
        rootAccountId: tenantId,
        accountId: tenantId,
        privacyConsentAt: new Date(),
      });
      await ensureAccountMembership({ user, rootAccountId: tenantId, role: 'student' });
    }
    if (!user) {
      const err = new Error('No local account for this SAML identity');
      err.status = 403;
      throw err;
    }
    await linkLoginId({ user, provider, uniqueId: (email || externalId).toLowerCase(), externalId });
  }

  if (!user || user.accountStatus === 'suspended') {
    const err = new Error('Account unavailable');
    err.status = 403;
    throw err;
  }

  await ensureAccountMembership({ user, rootAccountId: tenantId, role: user.role });
  return { user, token: user.getSignedJwtToken() };
}

module.exports = {
  beginSamlLogin,
  completeSamlLogin,
  samlSettingsProblem,
};
