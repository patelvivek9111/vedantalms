const AccountQuota = require('../../models/accountQuota.model');
const User = require('../../models/user.model');
const AccountUser = require('../../models/accountUser.model');
const FileAsset = require('../../models/fileAsset.model');
const { getTenantRootAccountId } = require('../../utils/tenantContext');
const { incrWithExpire } = require('../../utils/cache');

async function ensureQuota(rootAccountId, { planCode } = {}) {
  if (!rootAccountId) {
    const err = new Error('rootAccountId is required for quotas');
    err.status = 400;
    throw err;
  }
  let doc = await AccountQuota.findOne({ rootAccountId });
  const Account = require('../../models/account.model');
  const account = await Account.findById(rootAccountId).select('planCode').lean();
  const accountPlan = planCode || account?.planCode || 'standard';

  if (!doc) {
    const defaults = AccountQuota.defaultsForPlan(accountPlan);
    doc = await AccountQuota.create({
      rootAccountId,
      accountId: rootAccountId,
      planCode: accountPlan,
      ...defaults,
    });
  } else if (account?.planCode && doc.planCode !== account.planCode && !planCode) {
    // Heal drift: Account.planCode is canonical label from platform
    doc.planCode = account.planCode;
    await doc.save();
  }
  return doc;
}

async function getQuota(rootAccountId) {
  return ensureQuota(rootAccountId);
}

async function updateQuota(rootAccountId, patch = {}) {
  const doc = await ensureQuota(rootAccountId, { planCode: patch.planCode });
  const planChanged = Boolean(patch.planCode) && patch.planCode !== doc.planCode;
  const allowed = [
    'planCode',
    'maxSeats',
    'maxStorageBytes',
    'apiRateLimitPerMinute',
    'notes',
  ];
  for (const key of allowed) {
    if (patch[key] !== undefined) doc[key] = patch[key];
  }
  if (planChanged) {
    // A new plan brings its own limits, except one that was set in the same change.
    const defaults = AccountQuota.defaultsForPlan(patch.planCode);
    for (const key of Object.keys(defaults)) if (patch[key] === undefined) doc[key] = defaults[key];
  }
  await doc.save();
  apiLimits.delete(String(rootAccountId));

  if (patch.planCode) {
    const Account = require('../../models/account.model');
    await Account.updateOne(
      { _id: rootAccountId, parentAccountId: null },
      { $set: { planCode: patch.planCode } }
    );
  }
  return doc;
}

async function recountSeats(rootAccountId) {
  const membershipCount = await AccountUser.countDocuments({
    rootAccountId,
    workflowState: 'active',
  });
  const userCount = await User.countDocuments({
    rootAccountId,
    accountStatus: { $ne: 'suspended' },
  });
  const seatsUsed = Math.max(membershipCount, userCount);
  await AccountQuota.updateOne({ rootAccountId }, { $set: { seatsUsed } });
  return seatsUsed;
}

async function recountStorage(rootAccountId) {
  const [row] = await FileAsset.aggregate([
    { $match: { rootAccountId, isDeleted: false } },
    { $group: { _id: null, total: { $sum: '$size' } } },
  ]);
  const storageUsedBytes = row?.total || 0;
  await AccountQuota.updateOne({ rootAccountId }, { $set: { storageUsedBytes } });
  return storageUsedBytes;
}

async function assertSeatAvailable(rootAccountId, { additional = 1 } = {}) {
  const quota = await ensureQuota(rootAccountId);
  const used = await recountSeats(rootAccountId);
  if (used + additional > quota.maxSeats) {
    const err = new Error(
      `Seat quota exceeded (${used}/${quota.maxSeats}). Upgrade the institution plan.`
    );
    err.status = 403;
    err.statusCode = 403;
    err.code = 'SEAT_QUOTA_EXCEEDED';
    throw err;
  }
  return { used, maxSeats: quota.maxSeats };
}

async function assertStorageWithinQuota(rootAccountId, additionalBytes = 0) {
  if (!rootAccountId) return { allowed: true };
  const quota = await ensureQuota(rootAccountId);
  const used = await recountStorage(rootAccountId);
  if (used + additionalBytes > quota.maxStorageBytes) {
    const err = new Error('Institution storage quota exceeded');
    err.status = 413;
    err.statusCode = 413;
    err.code = 'TENANT_STORAGE_QUOTA_EXCEEDED';
    throw err;
  }
  return { used, maxStorageBytes: quota.maxStorageBytes };
}

// Every request asks for its school's limit, so each server remembers it for a minute.
const LIMIT_MS = 60_000;
const apiLimits = new Map();

async function apiLimitFor(rootAccountId) {
  const key = String(rootAccountId);
  const known = apiLimits.get(key);
  if (known && Date.now() - known.at < LIMIT_MS) return known.limit;
  const quota = await ensureQuota(rootAccountId);
  const limit = quota.apiRateLimitPerMinute || 600;
  apiLimits.set(key, { limit, at: Date.now() });
  return limit;
}

/**
 * Per-tenant API rate limit. Falls back to allow when Redis unavailable.
 */
async function assertApiRateLimit(rootAccountId) {
  if (!rootAccountId) return { allowed: true, skipped: true };
  const limit = await apiLimitFor(rootAccountId);
  const minute = Math.floor(Date.now() / 60000);
  const key = `tenant:api:${rootAccountId}:${minute}`;
  const count = await incrWithExpire(key, 90);
  if (count == null) return { allowed: true, skipped: true };
  if (count > limit) {
    const err = new Error('Institution API rate limit exceeded');
    err.status = 429;
    err.statusCode = 429;
    err.code = 'TENANT_RATE_LIMIT';
    throw err;
  }
  return { allowed: true, count, limit };
}

function resolveRootAccountId(explicit) {
  return explicit || getTenantRootAccountId();
}

module.exports = {
  ensureQuota,
  getQuota,
  updateQuota,
  recountSeats,
  recountStorage,
  assertSeatAvailable,
  assertStorageWithinQuota,
  assertApiRateLimit,
  resolveRootAccountId,
};
