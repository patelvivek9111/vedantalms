const mongoose = require('mongoose');
const { plainValidationMessage } = require('../utils/fieldChecks');
const { permissionRole } = require('../utils/roles');
const Account = require('../models/account.model');
const AccountDomain = require('../models/accountDomain.model');
const AccountBrand = require('../models/accountBrand.model');
const { serializeBrand } = require('./accountBrand.controller');
const AccountFeatureFlag = require('../models/accountFeatureFlag.model');
const AuthenticationProvider = require('../models/authenticationProvider.model');
const ContactLead = require('../models/contactLead.model');
const SystemAuditEvent = require('../models/systemAuditEvent.model');
const { ensureDefaultRootAccount } = require('../services/tenancy/ensureDefaultRootAccount.service');
const { provisionRootAccount, provisionFromContactLead, checkSchoolFields } = require('../services/tenancy/provisionAccount.service');
const schools = require('../services/tenancy/platformSchools.service');
const {
  getQuota,
  updateQuota,
  recountSeats,
  recountStorage,
  ensureQuota,
} = require('../services/tenancy/accountQuota.service');
const { setDemoDates } = require('../services/tenancy/demoDates.service');
const domainTls = require('../services/tenancy/domainTls.service');
const {
  startImpersonation,
  endImpersonation,
} = require('../services/tenancy/impersonation.service');
const { resolveShardForRoot } = require('../config/tenantShardMap');
const { clearTenantCache } = require('../middleware/tenant');
const { isPublicRegistrationDisabled } = require('../services/securityPolicy.service');
const { enqueueJob } = require('../services/jobQueue.service');

/** Sends an error on, with a wrong value in a form as the sender's mistake and not the server's. */
function sendError(res, err) {
  if (err.name === 'ValidationError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
  return res.status(err.status || 500).json({ success: false, message: err.message });
}

const handle = (fn, status = 200) => async (req, res) => {
  try {
    return res.status(status).json({ success: true, data: await fn(req) });
  } catch (err) {
    return sendError(res, err);
  }
};

function requirePlatformAdmin(req, res, next) {
  if (permissionRole(req.user) !== 'platform_admin') {
    return res.status(403).json({
      success: false,
      message: 'Platform admin access required',
    });
  }
  return next();
}

async function loadRootAccount(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  return Account.findOne({ _id: id, parentAccountId: null, workflowState: { $ne: 'deleted' } });
}

/** Public: branding + identity + auth providers for the resolved tenant host. */
exports.getCurrentTenant = async (req, res) => {
  try {
    // Canvas gateway: marketing hosts are not a school until Find Your School picks one.
    if (req.isMarketingPortal) {
      return res.json({
        success: true,
        data: {
          portal: 'marketing',
          rootAccountId: null,
          name: 'MYSL8TE',
          code: null,
          planCode: null,
          workflowState: 'active',
          institutionMode: null,
          timezone: null,
          studentEmailMode: null,
          studentActivationEnabled: false,
          brand: {
            displayName: 'MYSL8TE',
            wordmark: 'MYSL8TE',
            logoUrl: '',
            faviconUrl: '',
            loginBackgroundUrl: '',
            loginTagline: 'Find your school to continue.',
            primaryColor: '#4F46E5',
            secondaryColor: '#7C3AED',
          },
          domains: [],
          authProviders: [],
          publicRegistrationDisabled: true,
        },
      });
    }

    const account = req.account || (req.rootAccountId ? await Account.findById(req.rootAccountId) : null);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Institution not found' });
    }
    const rootId = account.rootAccountId || account._id;
    const [brand, domains, providers] = await Promise.all([
      AccountBrand.getForRoot(rootId),
      AccountDomain.find({ rootAccountId: rootId })
        .select('host isPrimary isCustomDomain verifiedAt tlsStatus')
        .lean(),
      AuthenticationProvider.find({ rootAccountId: rootId, workflowState: 'active' })
        .select('authType name position jitProvisioning')
        .sort({ position: 1 })
        .lean(),
    ]);

    return res.json({
      success: true,
      data: {
        portal: 'school',
        rootAccountId: rootId,
        name: account.name,
        code: account.code,
        planCode: account.planCode,
        workflowState: account.workflowState,
        institutionMode: account.institutionMode,
        timezone: account.timezone,
        studentEmailMode: account.studentEmailMode || 'already-provided',
        studentActivationEnabled: account.studentEmailMode === 'auto-generate' && Boolean(account.domain),
        brand: serializeBrand(brand),
        domains,
        authProviders: providers,
        publicRegistrationDisabled: isPublicRegistrationDisabled(rootId),
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.listAccounts = async (req, res) => {
  try {
    const data = await schools.listSchools();
    return res.json({ success: true, count: data.length, data });
  } catch (err) {
    return sendError(res, err);
  }
};

exports.getOverview = handle(() => schools.overview());

async function rootOr404(id) {
  const account = await loadRootAccount(id);
  if (!account) throw Object.assign(new Error('We could not find that school.'), { status: 404 });
  return account;
}

exports.getAccount = handle(async (req) => schools.getSchool(await rootOr404(req.params.id), req.user));

exports.inviteAdmin = handle(async (req) => schools.inviteAdmin(req.user, await rootOr404(req.params.id), req.body?.email), 201);

exports.removeInvite = handle(async (req) => {
  await schools.removeInvite(await rootOr404(req.params.id), req.params.inviteId);
  return { removed: true };
});

exports.setDemoDates = handle(async (req) => {
  const account = await rootOr404(req.params.id);
  const result = await setDemoDates(account, req.params.courseId, req.body);
  await schools.record(req.user, account, 'demo_dates');
  return result;
});

exports.updateContactLead = handle((req) => schools.updateLead(req.params.id, req.body));

exports.createRootAccount = async (req, res) => {
  try {
    const {
      name,
      code,
      host,
      institutionMode,
      timezone,
      adminEmail,
      adminPassword,
      adminFirstName,
      adminLastName,
      planCode,
      leadId,
      isDemo,
    } = req.body || {};

    const result = await provisionRootAccount({
      name,
      code,
      host,
      institutionMode: institutionMode || 'mixed',
      timezone: timezone || 'UTC',
      adminEmail,
      adminPassword,
      adminFirstName: adminFirstName || 'Institution',
      adminLastName: adminLastName || 'Admin',
      planCode: planCode || 'standard',
      isDemo: isDemo === true,
    });
    const { account } = result;
    await schools.record(req.user, account, 'created');
    if (leadId) await schools.closeLead(leadId, account, req.user);
    // Without a password there is no login yet, so the admin gets a link to choose one. The school
    // exists either way: if this fails, the invitation can be sent from its page.
    const invite =
      adminEmail && !adminPassword
        ? await schools.inviteAdmin(req.user, account, adminEmail).catch((err) => {
            console.error('Could not invite the first admin:', err.message);
            return null;
          })
        : null;

    return res.status(201).json({
      success: true,
      data: {
        account,
        adminUserId: result.adminUser?._id || null,
        invite,
        quota: result.quota || null,
      },
    });
  } catch (err) {
    return sendError(res, err);
  }
};

/** Suspending the school that MySl8te's admins belong to would shut them out, with nobody left to undo it. */
function refuseOwnSchool(req, account) {
  if (String(req.user.rootAccountId) !== String(account._id)) return;
  throw Object.assign(new Error('MySl8te admins sign in through this one, so it cannot be suspended.'), { status: 400 });
}

exports.updateRootAccount = async (req, res) => {
  try {
    const account = await loadRootAccount(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Account not found' });

    const {
      name,
      timezone,
      institutionMode,
      planCode,
      workflowState,
      registrarContactEmail,
      domain,
      studentEmailMode,
    } = req.body || {};

    checkSchoolFields({
      name: name ?? undefined,
      timezone: timezone ?? undefined,
      institutionMode: institutionMode ?? undefined,
      planCode: planCode ?? undefined,
    });
    const stateBefore = account.workflowState;
    if (workflowState != null && workflowState !== 'active') refuseOwnSchool(req, account);

    if (name != null) account.name = String(name).trim();
    if (timezone != null) account.timezone = timezone;
    if (institutionMode != null) {
      const { setInstitutionMode } = require('../services/tenancy/institutionMode.service');
      await setInstitutionMode(account._id, institutionMode);
      account.institutionMode = institutionMode;
    }
    if (registrarContactEmail != null) account.registrarContactEmail = registrarContactEmail;
    if (planCode != null) {
      account.planCode = planCode;
      await updateQuota(account._id, { planCode });
    }
    if (workflowState != null) {
      if (!['active', 'suspended', 'deleted'].includes(workflowState)) {
        return res.status(400).json({ success: false, message: 'Invalid workflowState' });
      }
      account.workflowState = workflowState;
    }

    let nextDomain = account.domain || '';
    if (domain !== undefined) {
      const normalizedDomain = String(domain || '')
        .trim()
        .toLowerCase()
        .replace(/^@/, '');
      if (normalizedDomain === '') {
        nextDomain = '';
      } else if (
        !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(normalizedDomain) ||
        normalizedDomain.includes('@') ||
        /\s/.test(normalizedDomain)
      ) {
        return res.status(400).json({
          success: false,
          message:
            'Invalid domain. Use a hostname like lincolnhigh.edu (letters, numbers, hyphens, at least one dot; no @ or spaces).',
        });
      } else {
        nextDomain = normalizedDomain;
      }
      account.domain = nextDomain;
    }

    if (studentEmailMode !== undefined) {
      if (!['auto-generate', 'already-provided'].includes(studentEmailMode)) {
        return res.status(400).json({
          success: false,
          message: "studentEmailMode must be 'auto-generate' or 'already-provided'",
        });
      }
      if (studentEmailMode === 'auto-generate' && !nextDomain) {
        return res.status(400).json({
          success: false,
          message:
            'domain is required when studentEmailMode is auto-generate (self-service activation needs an email domain)',
        });
      }
      account.studentEmailMode = studentEmailMode;
    }

    await account.save();
    if (name != null) {
      const { syncInstitutionIdentity } = require('../services/tenancy/institutionIdentity.service');
      await syncInstitutionIdentity(account._id, account.name);
    }
    clearTenantCache();
    if (account.workflowState !== stateBefore) {
      await schools.record(req.user, account, account.workflowState === 'active' ? 'restored' : account.workflowState);
    }
    return res.json({ success: true, data: account });
  } catch (err) {
    return sendError(res, err);
  }
};

exports.getAccountQuota = async (req, res) => {
  try {
    const account = await loadRootAccount(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Account not found' });
    const quota = await getQuota(account._id);
    const seatsUsed = await recountSeats(account._id);
    const storageUsedBytes = await recountStorage(account._id);
    return res.json({
      success: true,
      data: {
        ...quota.toObject(),
        seatsUsed,
        storageUsedBytes,
        shard: resolveShardForRoot({ rootAccountId: account._id, accountCode: account.code }),
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.putAccountQuota = async (req, res) => {
  try {
    const account = await loadRootAccount(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Account not found' });
    const quota = await updateQuota(account._id, req.body || {});
    if (req.body?.planCode) {
      account.planCode = req.body.planCode;
      await account.save();
    }
    return res.json({ success: true, data: quota });
  } catch (err) {
    return sendError(res, err);
  }
};

exports.addAccountDomain = async (req, res) => {
  try {
    const account = await loadRootAccount(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Account not found' });
    const { host, isPrimary, isCustomDomain } = req.body || {};
    const domain = await domainTls.addDomain(account._id, host, {
      isPrimary: Boolean(isPrimary),
      isCustomDomain: isCustomDomain !== false,
    });
    clearTenantCache();
    return res.status(201).json({ success: true, data: domain });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.requestDomainVerification = async (req, res) => {
  try {
    const result = await domainTls.requestVerification(req.params.domainId, req.params.id);
    return res.json({ success: true, data: result });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.verifyAccountDomain = async (req, res) => {
  try {
    const domain = await domainTls.markVerified(req.params.domainId, req.params.id, {
      force: req.body?.force !== false,
    });
    clearTenantCache();
    return res.json({ success: true, data: domain });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.tlsCallback = async (req, res) => {
  try {
    const secret =
      req.get('x-tls-callback-secret') ||
      req.body?.secret ||
      (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const domain = await domainTls.applyTlsCallback({
      domainId: req.body?.domainId,
      host: req.body?.host,
      status: req.body?.status,
      expiresAt: req.body?.expiresAt,
      error: req.body?.error,
      secret,
    });
    clearTenantCache();
    return res.json({ success: true, data: domain });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.exportAccount = async (req, res) => {
  try {
    const account = await loadRootAccount(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Account not found' });

    const { job, async: isAsync } = await enqueueJob(
      'export.institution',
      {
        rootAccountId: account._id,
        sections: req.body?.sections,
        notes: req.body?.notes || `Export for ${account.code}`,
      },
      req.user,
      { rootAccountId: account._id }
    );

    return res.status(isAsync ? 202 : 200).json({
      success: true,
      async: isAsync,
      data: job,
    });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.offboardAccount = async (req, res) => {
  try {
    const account = await loadRootAccount(req.params.id);
    if (!account) return res.status(404).json({ success: false, message: 'Account not found' });

    refuseOwnSchool(req, account);

    const { job } = await enqueueJob(
      'export.institution',
      {
        rootAccountId: account._id,
        sections: ['users', 'courses', 'enrollments', 'systemSettings', 'fileAssets', 'permissionsRoles'],
        notes: `Offboard export for ${account.code}`,
      },
      req.user,
      { rootAccountId: account._id }
    );

    account.workflowState = 'suspended';
    await account.save();
    clearTenantCache();
    await schools.record(req.user, account, 'suspended');

    return res.json({
      success: true,
      data: {
        account,
        exportJobId: job._id,
        message: 'Institution suspended after export job enqueue',
      },
    });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.startImpersonation = async (req, res) => {
  try {
    const { targetUserId, rootAccountId, reason } = req.body || {};
    if (!targetUserId) {
      return res.status(400).json({ success: false, message: 'targetUserId is required' });
    }
    const result = await startImpersonation({
      actor: req.user,
      targetUserId,
      rootAccountId: rootAccountId || req.rootAccountId,
      reason,
      ip: req.ip,
      requestId: req.requestId,
    });
    return res.status(201).json({
      success: true,
      data: {
        token: result.token,
        sessionId: result.session._id,
        targetUserId: result.target._id,
        rootAccountId: result.session.rootAccountId,
      },
    });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.endImpersonation = async (req, res) => {
  try {
    const session = await endImpersonation({
      actor: req.user,
      sessionId: req.body?.sessionId,
      ip: req.ip,
      requestId: req.requestId,
    });
    return res.json({ success: true, data: session });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.listImpersonationAudit = async (req, res) => {
  try {
    const filter = { entityType: 'support_impersonation' };
    if (req.query.rootAccountId) filter.rootAccountId = req.query.rootAccountId;
    const rows = await SystemAuditEvent.find(filter)
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('actor', 'firstName lastName email')
      .lean();
    return res.json({ success: true, count: rows.length, data: rows });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.setFeatureFlag = async (req, res) => {
  try {
    const { rootAccountId, key, enabled, value } = req.body || {};
    if (!rootAccountId || !key) {
      return res.status(400).json({ success: false, message: 'rootAccountId and key are required' });
    }
    const row = await AccountFeatureFlag.findOneAndUpdate(
      { rootAccountId, key },
      { $set: { enabled: Boolean(enabled), value: value ?? null } },
      { upsert: true, returnDocument: 'after' }
    );
    return res.json({ success: true, data: row });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.ensureDefault = async (req, res) => {
  try {
    const root = await ensureDefaultRootAccount();
    await ensureQuota(root._id);
    clearTenantCache();
    return res.json({ success: true, data: root });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.listContactLeads = async (req, res) => {
  try {
    const status = req.query.status;
    const filter = status && status !== 'all' ? { status } : {};
    const leads = await ContactLead.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    return res.json({ success: true, count: leads.length, data: leads });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.provisionContactLead = async (req, res) => {
  try {
    const { host, code, adminPassword, planCode } = req.body || {};
    const result = await provisionFromContactLead(req.params.id, {
      host,
      code,
      adminPassword,
      planCode,
      provisionedBy: req.user._id,
    });
    return res.status(result.alreadyProvisioned ? 200 : 201).json({
      success: true,
      data: {
        account: result.account,
        adminUserId: result.adminUser?._id || null,
        temporaryPassword: result.temporaryPassword || null,
        lead: result.lead,
        alreadyProvisioned: result.alreadyProvisioned,
      },
    });
  } catch (err) {
    return res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

exports.requirePlatformAdmin = requirePlatformAdmin;
