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

const SUSPENDED_MESSAGE = 'MySl8te is paused for your school. Please contact your school office.';

let defaultRootCache = { id: null, loadedAt: 0 };
const DEFAULT_CACHE_MS = 60_000;

async function resolveDefaultRootId() {
  const now = Date.now();
  if (defaultRootCache.id && now - defaultRootCache.loadedAt < DEFAULT_CACHE_MS) {
    return defaultRootCache.id;
  }
  const root = await ensureDefaultRootAccount();
  defaultRootCache = { id: root._id, loadedAt: now };
  return root._id;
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
      account = await Account.findOne({
        _id: headerAccountId,
        parentAccountId: null,
        workflowState: 'active',
      });
      if (account) {
        rootAccountId = account._id;
        resolvedVia = 'accountId';
      }
    }

    if (!rootAccountId && accountCode) {
      account = await findRootAccountByCode(accountCode);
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
      const domain = await AccountDomain.findOne({ host }).lean();
      if (domain) {
        const candidate = await Account.findOne({ _id: domain.rootAccountId });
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
      rootAccountId = await resolveDefaultRootId();
      account = (await Account.findById(rootAccountId)) || (await ensureDefaultRootAccount());
      resolvedVia = 'marketing';
    }

    if (!rootAccountId) {
      rootAccountId = await resolveDefaultRootId();
      account = (await Account.findById(rootAccountId)) || (await ensureDefaultRootAccount());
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
  defaultRootCache = { id: null, loadedAt: 0 };
}

module.exports = {
  SUSPENDED_MESSAGE,
  resolveTenant,
  hostFromRequest,
  clearTenantCache,
  resolveDefaultRootId,
  accountOverrideFromRequest,
};
