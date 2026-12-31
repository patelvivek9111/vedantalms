const Account = require('../../models/account.model');
const AccountDomain = require('../../models/accountDomain.model');
const AccountBrand = require('../../models/accountBrand.model');
const SystemSettings = require('../../models/systemSettings.model');
const InstitutionGradingPolicy = require('../../models/institutionGradingPolicy.model');
const AuthenticationProvider = require('../../models/authenticationProvider.model');
const User = require('../../models/user.model');
const ContactLead = require('../../models/contactLead.model');
const { ensureAccountMembership } = require('./accountMembership.service');
const { clearTenantCache } = require('../../middleware/tenant');
const { DEFAULT_GRADING_POLICY } = require('../../shared/grading/policyDefaults.cjs');
const { validatePassword } = require('../../utils/passwordPolicy');

const MODES = ['school', 'college', 'mixed'];
const PLANS = ['free', 'starter', 'standard', 'enterprise'];
const CODE = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
const EMAIL = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function isTimezone(value) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Checks a school's name, type, plan or time zone. Only the fields that are given. */
function checkSchoolFields({ name, institutionMode, planCode, timezone }) {
  if (name !== undefined && !(typeof name === 'string' && name.trim() && name.trim().length <= 200)) {
    throw fail(400, 'Enter a name of up to 200 characters.');
  }
  if (institutionMode !== undefined && !MODES.includes(institutionMode)) throw fail(400, 'Choose school, college, or both.');
  if (planCode !== undefined && !PLANS.includes(planCode)) throw fail(400, 'Choose a plan from the list.');
  if (timezone !== undefined && !(typeof timezone === 'string' && isTimezone(timezone))) throw fail(400, 'Choose a time zone from the list.');
}

function checkAdmin({ email, password }) {
  if (!EMAIL.test(email)) throw fail(400, 'Enter a valid email address for the admin.');
  if (password) {
    const check = validatePassword(password);
    if (!check.valid) throw fail(400, check.message);
  }
}

/** Takes back a school that could not be finished, so its code and address can be used again. */
async function undoCreate(rootAccountId) {
  const models = [
    AccountDomain,
    AccountBrand,
    SystemSettings,
    InstitutionGradingPolicy,
    AuthenticationProvider,
    require('../../models/accountQuota.model'),
    require('../../models/accountUser.model'),
    require('../../models/pseudonym.model'),
    User,
  ];
  for (const model of models) await model.deleteMany({ rootAccountId });
  await Account.deleteOne({ _id: rootAccountId });
}

function slugCodeFromOrg(organization) {
  const base = String(organization || 'ORG')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 12);
  const suffix = Date.now().toString(36).toUpperCase().slice(-4);
  return `${base || 'ORG'}${suffix}`.slice(0, 16);
}

/**
 * Provision a root Account (Canvas institution) with brand, settings, password auth, admin.
 */
async function provisionRootAccount({
  name,
  code,
  host,
  institutionMode = 'mixed',
  timezone = 'UTC',
  adminEmail,
  adminPassword,
  adminFirstName = 'Institution',
  adminLastName = 'Admin',
  planCode = 'standard',
  isDemo = false,
}) {
  if (!name || !code) throw fail(400, 'name and code are required');
  checkSchoolFields({ name, institutionMode, planCode: planCode || 'standard', timezone });
  const normalizedCode = String(code).trim().toUpperCase();
  if (!CODE.test(normalizedCode)) {
    throw fail(400, 'The code must be 2 to 32 letters or numbers, with no spaces. Hyphens are fine.');
  }
  if (adminPassword && !adminEmail) throw fail(400, 'Enter the admin\'s email address too.');
  const loginEmail = String(adminEmail || '').toLowerCase().trim();
  if (loginEmail) checkAdmin({ email: loginEmail, password: adminPassword });
  const existing = await Account.findOne({
    code: normalizedCode,
    parentAccountId: null,
    workflowState: { $ne: 'deleted' },
  });
  if (existing) {
    throw fail(409, 'Account code already exists');
  }
  const normalizedHost = host ? AccountDomain.normalizeHost(host) : '';
  if (normalizedHost && (await AccountDomain.exists({ host: normalizedHost }))) {
    throw fail(409, `Host ${normalizedHost} is already assigned`);
  }

  const account = await Account.create({
    name: String(name).trim(),
    code: normalizedCode,
    parentAccountId: null,
    institutionMode,
    timezone,
    planCode: planCode || 'standard',
    isDemo: isDemo === true,
  });

  try {
    if (normalizedHost) {
      await AccountDomain.create({
        rootAccountId: account._id,
        host: normalizedHost,
        isPrimary: true,
        isCustomDomain: !['localhost', '127.0.0.1'].includes(normalizedHost),
        verifiedAt: new Date(),
      });
    }

    await AccountBrand.getForRoot(account._id);
    await SystemSettings.create({
      rootAccountId: account._id,
      academic: { institutionMode },
      general: { siteName: String(name).trim() },
    });
    const { syncInstitutionIdentity } = require('./institutionIdentity.service');
    await syncInstitutionIdentity(account._id, name);
    await InstitutionGradingPolicy.create({
      key: `account:${account._id}`,
      rootAccountId: account._id,
      accountId: account._id,
      policy: { ...DEFAULT_GRADING_POLICY },
    });
    await AuthenticationProvider.ensurePasswordProvider(account._id);
    clearTenantCache();

    const { ensureQuota } = require('./accountQuota.service');
    const quota = await ensureQuota(account._id, { planCode: planCode || 'standard' });

    let adminUser = null;
    if (loginEmail && adminPassword) {
      adminUser = await User.create({
        firstName: adminFirstName,
        lastName: adminLastName,
        email: loginEmail,
        password: adminPassword,
        role: 'admin',
        rootAccountId: account._id,
        accountId: account._id,
        privacyConsentAt: new Date(),
      });
      await ensureAccountMembership({
        user: adminUser,
        rootAccountId: account._id,
        accountId: account._id,
        role: 'admin',
      });
    }

    return { account, adminUser, quota };
  } catch (err) {
    await undoCreate(account._id).catch((undoErr) => console.error('Could not undo a half-made school:', undoErr.message));
    clearTenantCache();
    throw err;
  }
}

async function provisionFromContactLead(
  leadId,
  { host, code, adminPassword, provisionedBy, planCode } = {}
) {
  const lead = await ContactLead.findById(leadId);
  if (!lead) {
    const err = new Error('Lead not found');
    err.status = 404;
    throw err;
  }
  if (lead.status === 'provisioned' && lead.provisionedRootAccountId) {
    return {
      account: await Account.findById(lead.provisionedRootAccountId),
      adminUser: null,
      lead,
      alreadyProvisioned: true,
    };
  }

  const accountCode = code || slugCodeFromOrg(lead.organization);
  const tempPassword =
    adminPassword ||
    `Welcome-${Math.random().toString(36).slice(-8)}A1!`;

  const result = await provisionRootAccount({
    name: lead.organization,
    code: accountCode,
    host,
    adminEmail: lead.email,
    adminPassword: tempPassword,
    adminFirstName: lead.name.split(/\s+/)[0] || 'Admin',
    adminLastName: lead.name.split(/\s+/).slice(1).join(' ') || 'User',
    planCode: planCode || 'starter',
  });

  lead.status = 'provisioned';
  lead.provisionedRootAccountId = result.account._id;
  lead.provisionedAt = new Date();
  lead.provisionedBy = provisionedBy || null;
  await lead.save();

  return {
    ...result,
    lead,
    temporaryPassword: adminPassword ? undefined : tempPassword,
    alreadyProvisioned: false,
  };
}

module.exports = {
  EMAIL,
  fail,
  checkSchoolFields,
  provisionRootAccount,
  provisionFromContactLead,
  slugCodeFromOrg,
};
