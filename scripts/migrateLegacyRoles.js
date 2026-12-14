/**
 * Move accounts off retired roles onto the six school roles, keeping their exact access.
 *
 *   node scripts/migrateLegacyRoles.js             # dry run: lists what would change
 *   node scripts/migrateLegacyRoles.js --apply     # makes the change
 *
 * - teaching_assistant -> Teacher with the `assistant` duty (same limits as before)
 * - department_admin   -> Office staff (registrar) limited to their branch (branchAccountId),
 *                         with the same permissions and account scope as before
 *
 * Permission checks read utils/roles.js permissionRole(), so a moved account passes exactly
 * the checks its old role passed. Running it twice changes nothing the second time.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');

async function planLegacyRoleMigration(db) {
  const users = db.collection('users');
  const tas = await users
    .find({ role: 'teaching_assistant' }, { projection: { _id: 1, email: 1, rootAccountId: 1, duties: 1 } })
    .toArray();
  const deptAdmins = await users
    .find(
      { role: 'department_admin' },
      { projection: { _id: 1, email: 1, rootAccountId: 1, accountId: 1 } }
    )
    .toArray();

  const changes = [];
  for (const u of tas) {
    const duties = Array.from(new Set([...(u.duties || []), 'assistant']));
    changes.push({
      _id: u._id,
      email: u.email,
      school: u.rootAccountId ? String(u.rootAccountId) : null,
      from: 'teaching_assistant',
      to: 'teacher',
      set: { role: 'teacher', duties },
    });
  }
  for (const u of deptAdmins) {
    const branch = u.accountId || u.rootAccountId || null;
    if (!branch) {
      changes.push({
        _id: u._id,
        email: u.email,
        school: null,
        from: 'department_admin',
        to: null,
        skipped: 'No school or branch on the account, so the branch limit cannot be kept',
      });
      continue;
    }
    changes.push({
      _id: u._id,
      email: u.email,
      school: u.rootAccountId ? String(u.rootAccountId) : null,
      from: 'department_admin',
      to: 'registrar',
      set: { role: 'registrar', branchAccountId: branch },
    });
  }
  return changes;
}

async function applyLegacyRoleMigration(db, changes) {
  let moved = 0;
  for (const c of changes) {
    if (!c.set) continue;
    // Guard on the old role so a re-run, or an account edited meanwhile, is left alone.
    const res = await db.collection('users').updateOne({ _id: c._id, role: c.from }, { $set: c.set });
    moved += res.modifiedCount;
  }
  return moved;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
  }
  await mongoose.connect(uri);
  try {
    const db = mongoose.connection.db;
    const changes = await planLegacyRoleMigration(db);
    if (!changes.length) {
      console.log('No accounts use a retired role. Nothing to do.');
      return;
    }
    console.table(
      changes.map((c) => ({ email: c.email, school: c.school, from: c.from, to: c.to || '-', note: c.skipped || '' }))
    );
    if (!apply) {
      console.log(`Dry run: ${changes.filter((c) => c.set).length} account(s) would move. Re-run with --apply.`);
      return;
    }
    const moved = await applyLegacyRoleMigration(db, changes);
    console.log(`Moved ${moved} account(s).`);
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

module.exports = { planLegacyRoleMigration, applyLegacyRoleMigration };
