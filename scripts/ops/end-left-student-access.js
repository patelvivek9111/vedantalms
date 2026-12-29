#!/usr/bin/env node
/**
 * Turns off the login and courses of students who left before leaving did this by itself.
 * Lists them only, unless run with --apply.
 *
 *   node scripts/ops/end-left-student-access.js [--apply]
 */
require('dotenv').config();
const mongoose = require('mongoose');

async function findLeavers() {
  const StudentRecord = require('../../models/sis/studentRecord.model');
  const Certificate = require('../../models/sis/certificate.model');
  const User = require('../../models/user.model');
  const { GONE } = require('../../services/sis/schoolAccess.service');
  const skip = { skipTenantScope: true };
  const withTc = await Certificate.distinct('studentId', { type: 'tc', status: 'issued', duplicateOf: null }).setOptions(skip);
  const records = await StudentRecord.find({ userId: { $ne: null }, $or: [{ status: { $in: GONE } }, { status: 'alumni', _id: { $in: withTc } }] })
    .setOptions(skip)
    .select('userId rootAccountId admissionNumber status')
    .lean();
  const open = await User.find({ _id: { $in: records.map((r) => r.userId) }, role: 'student', accountStatus: { $ne: 'suspended' } })
    .setOptions(skip)
    .distinct('_id');
  const ids = new Set(open.map(String));
  return records.filter((r) => ids.has(String(r.userId)));
}

async function run({ apply = false } = {}) {
  const { endAccess } = require('../../services/sis/schoolAccess.service');
  const leavers = await findLeavers();
  for (const r of leavers) {
    console.log(`${apply ? 'Ending' : 'Would end'} access: ${r.admissionNumber} (${r.status}), school ${r.rootAccountId}`);
    if (apply) await endAccess({ tenantId: r.rootAccountId, userId: r.userId, actorId: null });
  }
  console.log(`${leavers.length} student(s)${apply ? '' : '. Nothing changed; add --apply to do it.'}`);
  return leavers.length;
}

if (require.main === module) {
  mongoose
    .connect(process.env.MONGODB_URI)
    .then(() => run({ apply: process.argv.includes('--apply') }))
    .then(() => mongoose.disconnect())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { run };
