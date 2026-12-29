#!/usr/bin/env node
/**
 * Turns off the login and courses of students who left before leaving did this by itself.
 * Lists them only, unless run with --apply. This covers every school; the Office shows each school
 * its own list under Student records, Login, "Left, can still sign in".
 *
 *   node scripts/ops/end-left-student-access.js [--apply]
 */
require('dotenv').config();
const mongoose = require('mongoose');

async function run({ apply = false } = {}) {
  const { endAccess, leftWithAccess } = require('../../services/sis/schoolAccess.service');
  const leavers = await leftWithAccess();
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
