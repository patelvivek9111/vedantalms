/**
 * Read-only report: which accounts still use a retired role, and the school role each becomes.
 *
 *   node scripts/reportLegacyRoles.js            # table per school
 *   node scripts/reportLegacyRoles.js --json     # machine-readable
 *
 * Changes nothing. The move itself ships later, together with per-person duty switches
 * and branch-limited admins, so no one gains access they did not have before.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const { LEGACY_ROLES, LEGACY_ROLE_TARGETS, roleLabel } = require('../utils/roles');

const COURSE_ROLE_TARGETS = { ta: 'teacher', observer: 'parent' };

async function buildLegacyRoleReport(db) {
  const users = await db
    .collection('users')
    .aggregate([
      { $match: { role: { $in: LEGACY_ROLES } } },
      { $group: { _id: { school: '$rootAccountId', role: '$role' }, count: { $sum: 1 } } },
    ])
    .toArray();

  const memberships = await db
    .collection('accountusers')
    .aggregate([
      { $match: { roles: { $in: LEGACY_ROLES } } },
      { $unwind: '$roles' },
      { $match: { roles: { $in: LEGACY_ROLES } } },
      { $group: { _id: { school: '$rootAccountId', role: '$roles' }, count: { $sum: 1 } } },
    ])
    .toArray();

  const courseRoles = await db
    .collection('enrollments')
    .aggregate([
      { $match: { role: { $in: Object.keys(COURSE_ROLE_TARGETS) } } },
      { $group: { _id: { school: '$rootAccountId', role: '$role' }, count: { $sum: 1 } } },
    ])
    .toArray();

  const rows = [];
  const push = (kind, r, targets) =>
    rows.push({
      kind,
      school: r._id.school ? String(r._id.school) : '(no school)',
      role: r._id.role,
      becomes: roleLabel(targets[r._id.role]),
      count: r.count,
    });
  users.forEach((r) => push('user', r, LEGACY_ROLE_TARGETS));
  memberships.forEach((r) => push('membership', r, LEGACY_ROLE_TARGETS));
  courseRoles.forEach((r) => push('course enrollment', r, COURSE_ROLE_TARGETS));
  rows.sort((a, b) => a.school.localeCompare(b.school) || a.kind.localeCompare(b.kind) || a.role.localeCompare(b.role));
  return rows;
}

async function main() {
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
  }
  await mongoose.connect(uri);
  try {
    const rows = await buildLegacyRoleReport(mongoose.connection.db);
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify(rows, null, 2));
    } else if (!rows.length) {
      console.log('No accounts use a retired role.');
    } else {
      console.table(rows);
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { buildLegacyRoleReport };
