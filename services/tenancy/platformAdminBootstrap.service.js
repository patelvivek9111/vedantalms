'use strict';

const User = require('../../models/user.model');
const { validatePassword } = require('../../utils/passwordPolicy');
const { ensureAccountMembership, findUserByLoginId } = require('./accountMembership.service');

const PRODUCTION_MIN_LENGTH = 12;

function normalizeEmail(email) {
  return String(email || '').toLowerCase().trim();
}

function assertEmail(email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Platform admin email is not a valid email address');
  }
}

function assertPassword(password) {
  const check = validatePassword(password);
  if (!check.valid) throw new Error(check.message);
  if (process.env.NODE_ENV === 'production' && password.length < PRODUCTION_MIN_LENGTH) {
    throw new Error(`Platform admin password must be at least ${PRODUCTION_MIN_LENGTH} characters in production`);
  }
}

async function findLoginUser(rootAccountId, email) {
  return (
    (await findUserByLoginId(rootAccountId, email)) ||
    (await User.findOne({ email, rootAccountId }).select('+password'))
  );
}

/**
 * Create or update a platform admin on the default root account.
 * An existing school account is only converted when `promote` is true.
 */
async function upsertPlatformAdmin({
  rootAccountId,
  email: rawEmail,
  password = '',
  firstName = 'Platform',
  lastName = 'Admin',
  promote = false,
}) {
  const email = normalizeEmail(rawEmail);
  assertEmail(email);
  if (password) assertPassword(password);

  let user = await findLoginUser(rootAccountId, email);
  let created = false;

  if (user) {
    if (user.role !== 'platform_admin' && !promote) {
      throw new Error(`${email} already belongs to a ${user.role} account. Use another email, or pass --promote to convert it.`);
    }
    user.role = 'platform_admin';
    user.accountStatus = 'active';
    if (!user.rootAccountId) {
      user.rootAccountId = rootAccountId;
      user.accountId = rootAccountId;
    }
    if (password) {
      user.password = password;
      user.pendingPasswordSetup = false;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }
    await user.save();
  } else {
    if (!password) throw new Error('A new platform admin needs a password');
    user = await User.create({
      firstName,
      lastName,
      email,
      password,
      role: 'platform_admin',
      accountStatus: 'active',
      rootAccountId,
      accountId: rootAccountId,
    });
    created = true;
  }

  try {
    await ensureAccountMembership({ user, rootAccountId, accountId: rootAccountId, role: 'platform_admin' });
  } catch (err) {
    if (created) await User.deleteOne({ _id: user._id });
    throw err;
  }

  return { user, created };
}

/**
 * Startup hook: create the platform admin named by PLATFORM_ADMIN_EMAIL and
 * PLATFORM_ADMIN_PASSWORD. Existing accounts are never changed here, so a
 * password changed later survives restarts.
 */
async function bootstrapPlatformAdminFromEnv(rootAccountId, env = process.env) {
  const email = normalizeEmail(env.PLATFORM_ADMIN_EMAIL);
  const password = env.PLATFORM_ADMIN_PASSWORD || '';
  if (!email && !password) return { status: 'skipped' };
  if (!email || !password) {
    throw new Error('Set both PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD');
  }
  assertEmail(email);

  const existing = await findLoginUser(rootAccountId, email);
  if (existing) {
    if (existing.role === 'platform_admin') return { status: 'exists', email };
    throw new Error(`${email} already belongs to a ${existing.role} account. Choose another PLATFORM_ADMIN_EMAIL.`);
  }

  try {
    await upsertPlatformAdmin({ rootAccountId, email, password });
  } catch (err) {
    // Another instance starting at the same time may have created it first.
    const raced = err?.code === 11000 ? await findLoginUser(rootAccountId, email) : null;
    if (raced?.role === 'platform_admin') return { status: 'exists', email };
    throw err;
  }
  return { status: 'created', email };
}

module.exports = { upsertPlatformAdmin, bootstrapPlatformAdminFromEnv };
