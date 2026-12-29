const User = require('../models/user.model');
const Account = require('../models/account.model');
const { ensureAccountMembership } = require('./tenancy/accountMembership.service');

const MIN_PASSWORD_LENGTH = 12;

/**
 * Creates the first MySl8te admin (platform_admin) from PLATFORM_ADMIN_EMAIL and
 * PLATFORM_ADMIN_PASSWORD, for hosts without a shell (otherwise: scripts/createPlatformAdmin.js).
 *
 * It only ever creates a new login. An email that is already in use is left alone, so settings
 * left behind can't reset a password or turn a school's user into a MySl8te admin.
 * Neither the email nor the password is logged.
 *
 * @returns {Promise<string|null>} outcome, or null when not asked for
 */
async function createPlatformAdminOnStart({ rootAccountId, logger, env = process.env }) {
  const email = String(env.PLATFORM_ADMIN_EMAIL || '').toLowerCase().trim();
  const password = String(env.PLATFORM_ADMIN_PASSWORD || '');
  if (!email && !password) return null;

  const finish = (outcome, message, level = 'warn') => {
    logger[level]({ outcome }, `platformAdmin.startup: ${message}`);
    return outcome;
  };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return finish('invalid_email', 'nothing created. PLATFORM_ADMIN_EMAIL must be an email address.');
  }
  // Any school: the same address must not mean two different people at sign-in.
  const existing = await User.findOne({ email }).setOptions({ skipTenantScope: true }).select('role').lean();
  if (existing?.role === 'platform_admin') {
    return finish('already_exists', 'the admin already exists and was not changed. Remove the PLATFORM_ADMIN_ settings.');
  }
  if (existing) {
    return finish('email_in_use', 'nothing created. That email already belongs to another login. Use a different one.');
  }
  if (password.length < MIN_PASSWORD_LENGTH || !/[a-z]/i.test(password) || !/\d/.test(password)) {
    return finish('weak_password', `nothing created. PLATFORM_ADMIN_PASSWORD needs at least ${MIN_PASSWORD_LENGTH} characters, with a letter and a number.`);
  }

  const root = await Account.findById(rootAccountId).select('_id').lean();
  if (!root) return finish('no_root_account', 'nothing created. The default account was not found.');

  const user = await User.create({
    firstName: 'MySl8te',
    lastName: 'Admin',
    email,
    password,
    role: 'platform_admin',
    accountStatus: 'active',
    rootAccountId: root._id,
    accountId: root._id,
  });
  await ensureAccountMembership({ user, rootAccountId: root._id, accountId: root._id, role: 'platform_admin' });
  return finish('created', 'admin created. Sign in, then remove the PLATFORM_ADMIN_ settings.', 'info');
}

module.exports = { createPlatformAdminOnStart };
