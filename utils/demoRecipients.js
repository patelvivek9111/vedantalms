const mongoose = require('mongoose');

/**
 * People in a demo school are made up, but their addresses can belong to someone real, so no email goes
 * to them. An address that also has a login at a real school still gets its email.
 *
 * @param {string|string[]} to
 * @param {string|import('mongoose').Types.ObjectId|null} [schoolId] the school sending it, when known
 * @returns {Promise<string[]>} the addresses that may be emailed
 */
async function withoutDemoPeople(to, schoolId = null) {
  const list = (Array.isArray(to) ? to : String(to || '').split(',')).map((x) => String(x).trim()).filter(Boolean);
  if (!list.length || mongoose.connection.readyState !== 1) return list;
  try {
    const Account = require('../models/account.model');
    const demo = (await Account.distinct('_id', { isDemo: true })).map(String);
    if (!demo.length) return list;
    if (schoolId && demo.includes(String(schoolId))) return [];
    const User = require('../models/user.model');
    const users = await User.find({ email: { $in: list.map((x) => x.toLowerCase()) } })
      .setOptions({ skipTenantScope: true })
      .select('email rootAccountId')
      .lean();
    return list.filter((address) => {
      const logins = users.filter((u) => u.email === address.toLowerCase());
      return !logins.length || logins.some((u) => !demo.includes(String(u.rootAccountId)));
    });
  } catch (err) {
    // A real school's email matters more than this check, so carry on.
    console.error('Could not check for demo addresses:', err.message);
    return list;
  }
}

const DEMO_SKIPPED = { success: false, ok: false, code: 'DEMO_SCHOOL', error: 'Demo schools do not send email.', message: 'Demo schools do not send email.' };

module.exports = { withoutDemoPeople, DEMO_SKIPPED };
