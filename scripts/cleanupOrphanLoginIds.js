#!/usr/bin/env node
/**
 * Find login ids (Pseudonyms) and school memberships (AccountUsers) whose user no longer exists.
 * These are left behind by user deletions made before the delete cascade removed them.
 *
 * Dry run by default: prints what it would remove and changes nothing.
 *   node scripts/cleanupOrphanLoginIds.js           # report only
 *   node scripts/cleanupOrphanLoginIds.js --apply   # delete the orphans listed in the report
 *
 * Login no longer needs this to work (orphans are repaired safely on login), so running it is optional
 * housekeeping. Take a backup first and run it against a non-production copy before production.
 */
require('dotenv').config();
const mongoose = require('mongoose');

async function findOrphans() {
  const Pseudonym = require('../models/pseudonym.model');
  const AccountUser = require('../models/accountUser.model');
  const User = require('../models/user.model');

  const orphanIds = async (Model) => {
    const userIds = await Model.distinct('userId');
    const existing = new Set((await User.find({ _id: { $in: userIds } }).select('_id').lean()).map((u) => String(u._id)));
    return userIds.filter((id) => !existing.has(String(id)));
  };

  const pseudoOrphanUsers = await orphanIds(Pseudonym);
  const memberOrphanUsers = await orphanIds(AccountUser);
  const pseudonyms = await Pseudonym.find({ userId: { $in: pseudoOrphanUsers } })
    .select('_id userId rootAccountId uniqueId workflowState')
    .lean();
  const memberships = await AccountUser.find({ userId: { $in: memberOrphanUsers } })
    .select('_id userId accountId rootAccountId')
    .lean();
  return { pseudonyms, memberships };
}

async function cleanupOrphanLoginIds({ apply = false } = {}) {
  const Pseudonym = require('../models/pseudonym.model');
  const AccountUser = require('../models/accountUser.model');
  const { pseudonyms, memberships } = await findOrphans();
  const report = {
    mode: apply ? 'apply' : 'dry-run',
    orphanLoginIds: pseudonyms.map((p) => ({
      id: String(p._id),
      userId: String(p.userId),
      rootAccountId: String(p.rootAccountId),
      loginId: p.uniqueId,
    })),
    orphanMemberships: memberships.map((m) => ({
      id: String(m._id),
      userId: String(m.userId),
      accountId: String(m.accountId),
    })),
    deleted: { loginIds: 0, memberships: 0 },
  };
  if (apply) {
    // Re-check each user is still missing at delete time (a user could have been restored meanwhile).
    const User = require('../models/user.model');
    for (const p of pseudonyms) {
      if (await User.exists({ _id: p.userId })) continue;
      const r = await Pseudonym.deleteOne({ _id: p._id, userId: p.userId });
      report.deleted.loginIds += r.deletedCount || 0;
    }
    for (const m of memberships) {
      if (await User.exists({ _id: m.userId })) continue;
      const r = await AccountUser.deleteOne({ _id: m._id, userId: m.userId });
      report.deleted.memberships += r.deletedCount || 0;
    }
  }
  return report;
}

async function main() {
  const apply = process.argv.includes('--apply');
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/lms');
  const report = await cleanupOrphanLoginIds({ apply });
  console.log(JSON.stringify(report, null, 2));
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { cleanupOrphanLoginIds };
