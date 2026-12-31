'use strict';

const mongoose = require('mongoose');
const Account = require('../../models/account.model');
const AccountDomain = require('../../models/accountDomain.model');
const AccountInvite = require('../../models/accountInvite.model');
const AccountQuota = require('../../models/accountQuota.model');
const ContactLead = require('../../models/contactLead.model');
const SupportRequest = require('../../models/support/supportRequest.model');
const SystemAuditEvent = require('../../models/systemAuditEvent.model');
const User = require('../../models/user.model');
const { roleLabel } = require('../../utils/roles');
const { buildAccountInviteEmail } = require('../../utils/inviteEmailTemplate');
const { sendPlatformMail } = require('../../utils/contactFormMail');
const support = require('../support/support.service');
const { EMAIL, fail } = require('./provisionAccount.service');

/** What the MySl8te team sees across schools: how each one is doing, and what needs an answer. */

const ENTITY = 'institution';
const HOME_LIMIT = 6;
const idOf = (value) => String(value || '');
const nameOf = (user) => [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();

async function record(actor, account, action, details = {}) {
  await SystemAuditEvent.create({
    actor: actor._id,
    entityType: ENTITY,
    entityId: idOf(account._id),
    rootAccountId: account._id,
    action,
    severity: action === 'suspended' ? 'warning' : 'info',
    metadata: details,
  }).catch((err) => console.error('Could not record a school change:', err.message));
}

/** People, last sign-in and open help requests for each school, keyed by school id. */
async function statsFor(ids) {
  const [people, tickets, quotas, invites] = await Promise.all([
    User.aggregate([
      { $match: { rootAccountId: { $in: ids }, role: { $ne: 'platform_admin' }, isTestStudent: { $ne: true }, accountStatus: { $ne: 'suspended' } } },
      {
        $group: {
          _id: '$rootAccountId',
          people: { $sum: 1 },
          students: { $sum: { $cond: [{ $eq: ['$role', 'student'] }, 1, 0] } },
          teachers: { $sum: { $cond: [{ $eq: ['$role', 'teacher'] }, 1, 0] } },
          admins: { $sum: { $cond: [{ $eq: ['$role', 'admin'] }, 1, 0] } },
          lastSignIn: { $max: '$lastLogin' },
        },
      },
    ]),
    SupportRequest.aggregate([
      { $match: { rootAccountId: { $in: ids }, status: 'open' } },
      { $group: { _id: { school: '$rootAccountId', level: '$level' }, n: { $sum: 1 } } },
    ]),
    AccountQuota.find({ rootAccountId: { $in: ids } }).select('rootAccountId maxSeats').lean(),
    AccountInvite.distinct('rootAccountId', { rootAccountId: { $in: ids }, role: 'admin', acceptedAt: null, expiresAt: { $gt: new Date() } }),
  ]);
  const peopleBy = new Map(people.map((p) => [idOf(p._id), p]));
  const seatsBy = new Map(quotas.map((q) => [idOf(q.rootAccountId), q.maxSeats]));
  const invited = new Set(invites.map(idOf));
  const open = (id, level) => tickets.find((t) => idOf(t._id.school) === id && t._id.level === level)?.n || 0;
  return new Map(
    ids.map((raw) => {
      const id = idOf(raw);
      const p = peopleBy.get(id) || {};
      return [
        id,
        {
          people: p.people || 0,
          students: p.students || 0,
          teachers: p.teachers || 0,
          admins: p.admins || 0,
          adminInvited: invited.has(id),
          lastSignIn: p.lastSignIn || null,
          maxPeople: seatsBy.get(id) ?? null,
          ticketsWithSchool: open(id, 'school'),
          ticketsWithUs: open(id, 'platform'),
        },
      ];
    })
  );
}

async function listSchools() {
  const accounts = await Account.find({ parentAccountId: null, workflowState: { $ne: 'deleted' } }).sort({ name: 1 }).lean();
  const [stats, ours] = await Promise.all([statsFor(accounts.map((a) => a._id)), User.distinct('rootAccountId', { role: 'platform_admin' })]);
  const home = new Set(ours.map(idOf));
  return accounts.map((a) => ({ ...a, stats: stats.get(idOf(a._id)), holdsPlatformAdmins: home.has(idOf(a._id)) }));
}

async function getSchool(account, viewer) {
  const [stats, domains, admins, invites, quota, events] = await Promise.all([
    statsFor([account._id]),
    AccountDomain.find({ rootAccountId: account._id }).select('host isPrimary').sort({ isPrimary: -1, host: 1 }).lean(),
    User.find({ rootAccountId: account._id, role: 'admin' }).select('firstName lastName email lastLogin accountStatus').sort({ firstName: 1 }).limit(100).lean(),
    AccountInvite.find({ rootAccountId: account._id, role: 'admin', acceptedAt: null, expiresAt: { $gt: new Date() } }).select('email expiresAt').sort({ createdAt: -1 }).limit(50).lean(),
    require('./accountQuota.service').getQuota(account._id),
    SystemAuditEvent.find({ entityType: ENTITY, entityId: idOf(account._id) }).sort({ createdAt: -1 }).limit(10).populate('actor', 'firstName lastName').lean(),
  ]);
  return {
    ...(account.toObject ? account.toObject() : account),
    stats: { ...stats.get(idOf(account._id)), maxPeople: quota.maxSeats },
    /** MySl8te's own admins sign in through this one, so it has to stay on. */
    holdsPlatformAdmins: idOf(viewer.rootAccountId) === idOf(account._id),
    hosts: domains.map((d) => d.host),
    planLimits: Object.fromEntries(AccountQuota.PLAN_CODES.map((p) => [p, AccountQuota.defaultsForPlan(p).maxSeats])),
    admins: admins.map((u) => ({ id: idOf(u._id), name: nameOf(u), email: u.email, lastSignIn: u.lastLogin || null, suspended: u.accountStatus === 'suspended' })),
    invites: invites.map((i) => ({ id: idOf(i._id), email: i.email, expiresAt: i.expiresAt })),
    changes: events.map((e) => ({ id: idOf(e._id), action: e.action, at: e.createdAt, by: nameOf(e.actor), detail: e.metadata || {} })),
  };
}

const frontendBase = () => (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');

/** Invites someone to run a school. The link comes back too, for when no email can be sent. */
async function inviteAdmin(actor, account, rawEmail) {
  const email = String(rawEmail || '').toLowerCase().trim();
  if (!EMAIL.test(email)) throw fail(400, 'Enter a valid email address for the admin.');
  const existing = await User.findOne({ email, rootAccountId: account._id }).select('role').lean();
  if (existing) throw fail(409, `This email already has a login at ${account.name}, as ${roleLabel(existing.role).toLowerCase()}.`);

  // Only the newest link works, so an old one cannot be used after sending again.
  await AccountInvite.deleteMany({ rootAccountId: account._id, email, role: 'admin', acceptedAt: null });
  const { invite, rawToken } = await AccountInvite.createInvite({
    rootAccountId: account._id,
    accountId: account._id,
    email,
    role: 'admin',
    invitedBy: actor._id,
    ttlHours: 7 * 24,
  });
  const inviteUrl = `${frontendBase()}/accept-invite?token=${encodeURIComponent(rawToken)}`;
  const mail = buildAccountInviteEmail({ accountName: account.name, role: 'admin', inviteUrl, expiresAt: invite.expiresAt });
  const sent = await sendPlatformMail({ to: email, subject: mail.subject, text: mail.text, html: mail.html, schoolId: account._id }).catch(() => null);
  await record(actor, account, 'admin_invited', { email });
  return { email, expiresAt: invite.expiresAt, inviteUrl, emailed: Boolean(sent?.success) };
}

async function removeInvite(account, inviteId) {
  const gone = mongoose.isValidObjectId(inviteId)
    ? await AccountInvite.findOneAndDelete({ _id: inviteId, rootAccountId: account._id, role: 'admin', acceptedAt: null })
    : null;
  if (!gone) throw fail(404, 'We could not find that invitation.');
}

const leadOut = (l) => ({
  id: idOf(l._id),
  name: l.name,
  email: l.email,
  organization: l.organization,
  jobTitle: l.jobTitle,
  userCount: l.userCount,
  extra: l.extra || '',
  status: l.status,
  createdAt: l.createdAt,
});

const LEAD_STATUSES = ['new', 'contacted', 'rejected'];

async function updateLead(id, body = {}) {
  if (!LEAD_STATUSES.includes(body.status)) throw fail(400, 'Choose a status from the list.');
  const lead = mongoose.isValidObjectId(id) ? await ContactLead.findById(id) : null;
  if (!lead) throw fail(404, 'We could not find that enquiry.');
  if (lead.status === 'provisioned') throw fail(400, 'This enquiry already has a school.');
  lead.status = body.status;
  await lead.save();
  return leadOut(lead);
}

/** Ties a new school to the enquiry it came from. */
async function closeLead(leadId, account, actor) {
  if (!mongoose.isValidObjectId(leadId)) return;
  await ContactLead.updateOne(
    { _id: leadId, status: { $ne: 'provisioned' } },
    { $set: { status: 'provisioned', provisionedRootAccountId: account._id, provisionedAt: new Date(), provisionedBy: actor._id } }
  );
}

/** Everything on the platform admin's Home. Requests that schools passed on come first, then late ones. */
async function overview() {
  const now = new Date();
  const ours = { level: 'platform', status: 'open' };
  const passedOn = { ...ours, escalatedAt: { $ne: null } };
  const late = { ...ours, escalatedAt: null, dueAt: { $lt: now } };
  const enquiries = { status: { $in: ['new', 'contacted'] } };
  const some = (filter) => support.findRows(filter, 'due').limit(HOME_LIMIT);
  const [passedRows, lateRows, open, passedCount, lateCount, leads, leadCount, schools] = await Promise.all([
    some(passedOn),
    some(late),
    SupportRequest.countDocuments(ours),
    SupportRequest.countDocuments(passedOn),
    SupportRequest.countDocuments(late),
    ContactLead.find(enquiries).sort({ createdAt: -1 }).limit(HOME_LIMIT).lean(),
    ContactLead.countDocuments(enquiries),
    listSchools(),
  ]);
  return {
    tickets: {
      open,
      passedOn: { total: passedCount, rows: passedRows.map(support.deskRow) },
      late: { total: lateCount, rows: lateRows.map(support.deskRow) },
    },
    enquiries: { total: leadCount, rows: leads.map(leadOut) },
    schools,
  };
}

module.exports = { record, listSchools, getSchool, inviteAdmin, removeInvite, updateLead, closeLead, overview };
