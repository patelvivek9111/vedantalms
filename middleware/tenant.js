const mongoose = require('mongoose');
const Account = require('../models/account.model');
const AccountDomain = require('../models/accountDomain.model');
const {
  runWithTenant,
  setRequestTenant,
} = require('../utils/tenantContext');
const { ensureDefaultRootAccount } = require('../services/tenancy/ensureDefaultRootAccount.service');
const {
  isMarketingHost,
  findRootAccountByCode,
} = require('../services/tenancy/institutionDirectory.service');

const { remember, clearAccountLookups } = require('../utils/accountLookupCache');

const SUSPENDED_MESSAGE = 'MySl8te is paused for your school. Please contact your school office.';

/** Each request gets its own Account document, made from the remembered record. */
async function rememberAccount(key, find) {
  const record = await remember(key, async () => {
    const found = await find();
    return found ? found.toObject({ depopulate: true, virtuals: false, getters: false }) : null;
  });
  return record ? Account.hydrate(copyPlain(record)) : null;
}

/** ObjectIds and dates are never changed in place, so a copy of the top level and plain objects is enough. */
function copyPlain(value) {
  if (Array.isArray(value)) return value.map(copyPlain);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, copyPlain(inner)]));
  }
  return value;
}

/**
 * The default school. Setting it up (ensureDefaultRootAccount) takes about twenty database trips
 * and already ran at startup, so a request only looks the school up, and sets it up when it is missing.
 */
async function defaultRootAccount() {
  const code = (process.env.DEFAULT_ROOT_ACCOUNT_CODE || 'DEFAULT').toUpperCase();
  return rememberAccount('default', async () => {
    const root = await Account.findOne({ parentAccountId: null, code, workflowState: { $ne: 'deleted' } });
    return root && String(root.rootAccountId || '') === String(root._id) ? root : ensureDefaultRootAccount();
  });
}

async function resolveDefaultRootId() {
  return (await defaultRootAccount())._id;
}

function hostFromRequest(req) {
  const forwarded = req.get('x-forwarded-host');
  const raw = forwarded || req.get('host') || '';
  return AccountDomain.normalizeHost(raw.split(',')[0]);
}

function accountOverrideFromRequest(req) {
  const headerAccountId = req.get('x-account-id') || req.query.accountId;
  const codeRaw =
    req.get('x-account-code') || req.query.account || req.query.institution || '';
  return {
    headerAccountId: headerAccountId ? String(headerAccountId).trim() : '',
    accountCode: codeRaw ? String(codeRaw).trim().toUpperCase() : '',
  };
}

/**
 * Resolve root Account from Host / X-Account-Id / account code / fallback default.
 * Marketing hosts (Canvas gateway) set isMarketingPortal unless a school is explicitly chosen.
 */
async function resolveTenant(req, res, next) {
  try {
    const host = hostFromRequest(req);
    const { headerAccountId, accountCode } = accountOverrideFromRequest(req);
    const marketingHost = isMarketingHost(host);

    let rootAccountId = null;
    let account = null;
    let resolvedVia = 'default';
    let isMarketingPortal = false;

    if (headerAccountId && mongoose.isValidObjectId(String(headerAccountId))) {
      account = await rememberAccount(`id:${headerAccountId}`, () =>
        Account.findOne({ _id: headerAccountId, parentAccountId: null, workflowState: 'active' })
      );
      if (account) {
        rootAccountId = account._id;
        resolvedVia = 'accountId';
      }
    }

    if (!rootAccountId && accountCode) {
      account = await rememberAccount(`code:${accountCode}`, () => findRootAccountByCode(accountCode));
      if (account) {
        rootAccountId = account._id;
        resolvedVia = 'accountCode';
      } else if (await Account.exists({ parentAccountId: null, code: accountCode, workflowState: 'suspended' })) {
        return res.status(403).json({ success: false, message: SUSPENDED_MESSAGE, error: SUSPENDED_MESSAGE, code: 'INSTITUTION_SUSPENDED' });
      } else {
        return res.status(404).json({
          success: false,
          message: 'Institution not found for this account code',
          code: 'INSTITUTION_NOT_FOUND',
        });
      }
    }

    if (!rootAccountId && host && !marketingHost) {
      // Most requests come in on an address that belongs to no school, so that answer is kept too.
      const { domain } = await remember(`host:${host}`, async () => ({
        domain: await AccountDomain.findOne({ host }).lean(),
      }));
      if (domain) {
        const candidate = await rememberAccount(`any:${domain.rootAccountId}`, () =>
          Account.findOne({ _id: domain.rootAccountId })
        );
        if (!candidate || candidate.workflowState !== 'active') {
          return res.status(404).json({
            success: false,
            message: 'Institution not available for this host',
          });
        }
        rootAccountId = candidate._id;
        account = candidate;
        resolvedVia = 'host';
      }
    }

    if (!rootAccountId && marketingHost) {
      // Canvas gateway: marketing site is not a school login until the user picks one.
      isMarketingPortal = true;
      account = await defaultRootAccount();
      rootAccountId = account._id;
      resolvedVia = 'marketing';
    }

    if (!rootAccountId) {
      account = await defaultRootAccount();
      rootAccountId = account._id;
      resolvedVia = 'default';
    }

    if (!account) {
      account = await Account.findById(rootAccountId);
    }

    const context = {
      rootAccountId,
      accountId: rootAccountId,
      account,
      host,
      isPlatformAdmin: false,
      isMarketingPortal,
      resolvedVia,
    };

    setRequestTenant(req, context);
    req.isMarketingPortal = isMarketingPortal;
    req.tenantResolvedVia = resolvedVia;
    return runWithTenant(context, () => next());
  } catch (err) {
    console.error('resolveTenant failed:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Unable to resolve institution for this request',
    });
  }
}

function clearTenantCache() {
  clearAccountLookups();
}

module.exports = {
  SUSPENDED_MESSAGE,
  resolveTenant,
  hostFromRequest,
  clearTenantCache,
  resolveDefaultRootId,
  accountOverrideFromRequest,
};
