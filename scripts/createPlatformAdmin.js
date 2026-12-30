/**
 * Bootstrap a platform_admin (not creatable from school Admin UI).
 *
 * Usage:
 *   node scripts/createPlatformAdmin.js --list
 *   node scripts/createPlatformAdmin.js --email you@example.com --password 'YourPass12345'
 *   node scripts/createPlatformAdmin.js --email you@example.com --promote
 *
 * Env alternatives: PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD
 * Running it again for an existing platform admin resets that admin's password.
 * --promote: convert an existing school account (password unchanged unless --password given)
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/user.model');
const { resolveMongoDbName } = require('./resolveMongoDbName');
const { ensureDefaultRootAccount } = require('../services/tenancy/ensureDefaultRootAccount.service');
const { upsertPlatformAdmin } = require('../services/tenancy/platformAdminBootstrap.service');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) {
    return process.argv[i + 1];
  }
  return null;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

async function main() {
  const list = hasFlag('list');
  const email = String(arg('email') || process.env.PLATFORM_ADMIN_EMAIL || '')
    .toLowerCase()
    .trim();
  const password = arg('password') || process.env.PLATFORM_ADMIN_PASSWORD || '';
  const promote = hasFlag('promote');

  if (!list && !email) {
    throw new Error('Provide --email or PLATFORM_ADMIN_EMAIL');
  }
  if (!list && !promote && !password) {
    throw new Error('Provide --password or PLATFORM_ADMIN_PASSWORD (or use --promote on existing user)');
  }

  const uri = (process.env.MONGODB_URI || '').trim();
  if (!uri) throw new Error('MONGODB_URI is required');

  // Use the same database the server picks, or the account lands where login never looks.
  const dbName = resolveMongoDbName(uri);
  await mongoose.connect(uri, { dbName });
  console.log(`Database: ${dbName}`);

  if (list) {
    const admins = await User.find({ role: 'platform_admin' }).select('email accountStatus').lean();
    if (!admins.length) console.log('No platform admins found.');
    for (const admin of admins) console.log(`${admin.email} (${admin.accountStatus || 'active'})`);
    await mongoose.disconnect();
    return;
  }

  const root = await ensureDefaultRootAccount();
  const { user, created } = await upsertPlatformAdmin({
    rootAccountId: root._id,
    email,
    password,
    firstName: arg('firstName') || 'Platform',
    lastName: arg('lastName') || 'Admin',
    promote,
  });
  console.log(`${created ? 'Created' : 'Updated'} platform_admin: ${email} (id=${user._id})`);
  console.log(`Log in at /login?account=${encodeURIComponent(root.code)} with that email and password.`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err.message || err);
  try {
    await mongoose.disconnect();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
