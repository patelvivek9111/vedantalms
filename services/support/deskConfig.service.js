const mongoose = require('mongoose');
const SupportDeskConfig = require('../../models/support/supportDeskConfig.model');
const SupportRequest = require('../../models/support/supportRequest.model');
const Account = require('../../models/account.model');
const { addWorkingDays, addWorkingMinutes, isTimezone, minutesOf } = require('./workingTime');
const { EMAIL, deskIdOf, deskOf, fail, fullName, isDeskLead, same, staffAt, text } = require('./supportShared');

const { TOPICS, PRIORITIES } = SupportRequest;
const HOUR = 60;
/** How many of its open days a school may be late before MySl8te gets the request. */
const PASS_ON_DAYS = 2;
const DEFAULTS = Object.freeze({
  allDay: false,
  days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: d > 0 && d < 6, from: '09:00', to: '17:00' })),
  holidays: [],
  targets: { urgent: 2 * HOUR, high: 4 * HOUR, normal: 8 * HOUR, low: 16 * HOUR },
  showTarget: false,
  lateReminders: true,
  shareEvenly: false,
  topicOwners: [],
  autoSolveDays: 14,
  alertEmail: '',
});

/** A desk's settings with the defaults filled in. `deskId` is null for MySl8te. */
async function configFor(deskId) {
  const row = await SupportDeskConfig.findOne({ rootAccountId: deskId || null }).lean();
  if (row) return { ...DEFAULTS, ...row, saved: true };
  const account = deskId ? await Account.findById(deskId).select('timezone').lean() : null;
  return { ...DEFAULTS, timezone: isTimezone(account?.timezone) ? account.timezone : 'UTC', saved: false };
}

const passOnTime = (request, cfg) => (request.level === 'school' && request.dueAt ? addWorkingDays(request.dueAt, PASS_ON_DAYS, cfg) : null);

/** Starts the wait for a reply. `now` is when the person began waiting. */
async function startClock(request, now = new Date(), config = null) {
  const cfg = config || (await configFor(deskOf(request)));
  request.waitingSince = now;
  request.dueAt = addWorkingMinutes(now, cfg.targets[request.priority], cfg);
  request.lateTold = false;
  request.passOnAt = passOnTime(request, cfg);
  if (!request.firstReplyAt) request.firstReplyDueAt = request.dueAt;
}

function stopClock(request) {
  request.waitingSince = null;
  request.dueAt = null;
  request.lateTold = false;
  request.passOnAt = null;
}

/** Someone to answer a new request, from the desk's rules, or null when there is no rule. */
async function pickAssignee(request, config = null) {
  const cfg = config || (await configFor(deskOf(request)));
  const owner = cfg.topicOwners.find((o) => o.topic === request.topic)?.user;
  if (!owner && !cfg.shareEvenly) return null;
  const staff = (await staffAt(deskOf(request), { adminsOnly: request.requesterRole === 'admin' })).filter((s) => !same(s._id, request.requester));
  const byOwner = staff.find((s) => same(s._id, owner));
  if (byOwner) return byOwner;
  if (!cfg.shareEvenly || staff.length === 0) return null;
  const loads = await SupportRequest.aggregate([
    { $match: { assignee: { $in: staff.map((s) => s._id) }, status: 'open' } },
    { $group: { _id: '$assignee', n: { $sum: 1 } } },
  ]);
  const loadOf = new Map(loads.map((l) => [String(l._id), l.n]));
  return staff.reduce((best, s) => ((loadOf.get(String(s._id)) || 0) < (loadOf.get(String(best._id)) || 0) ? s : best));
}

async function getConfig(user) {
  const deskId = deskIdOf(user);
  const [cfg, staff] = await Promise.all([configFor(deskId), staffAt(deskId)]);
  return {
    canEdit: isDeskLead(user),
    saved: cfg.saved,
    timezone: cfg.timezone,
    allDay: cfg.allDay,
    days: cfg.days,
    holidays: cfg.holidays,
    targets: Object.fromEntries(PRIORITIES.map((p) => [p, cfg.targets[p]])),
    showTarget: cfg.showTarget,
    lateReminders: cfg.lateReminders,
    shareEvenly: cfg.shareEvenly,
    topicOwners: cfg.topicOwners.map((o) => ({ topic: o.topic, userId: String(o.user) })),
    autoSolveDays: cfg.autoSolveDays,
    alertEmail: cfg.alertEmail,
    staff: staff.map((s) => ({ id: String(s._id), name: fullName(s) })),
  };
}

function readDays(days) {
  if (!Array.isArray(days) || days.length !== 7) throw fail(400, 'Set the hours for each day of the week.');
  return days.map((d) => {
    const clean = { open: Boolean(d?.open), from: String(d?.from || '09:00'), to: String(d?.to || '17:00') };
    const valid = [clean.from, clean.to].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
    if (!valid || (clean.open && minutesOf(clean.to) <= minutesOf(clean.from))) throw fail(400, 'Closing time must be later than opening time.');
    return clean;
  });
}

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

async function putConfig(user, body = {}) {
  const deskId = deskIdOf(user);
  if (!isDeskLead(user)) throw fail(403, 'Only a school admin can change these settings.');
  if (!isTimezone(body.timezone)) throw fail(400, 'Choose a time zone from the list.');
  const set = { timezone: String(body.timezone), allDay: Boolean(body.allDay), days: readDays(body.days), updatedBy: user._id };
  if (!set.allDay && !set.days.some((d) => d.open)) throw fail(400, 'Open the desk on at least one day.');

  const holidays = Array.isArray(body.holidays) ? body.holidays.map(String) : [];
  if (holidays.length > 200 || !holidays.every(isDate)) throw fail(400, 'Check the dates when the desk is closed.');
  set.holidays = [...new Set(holidays)].sort();

  set.targets = {};
  for (const p of PRIORITIES) {
    const minutes = Math.round(Number(body.targets?.[p]));
    if (!(minutes >= 15 && minutes <= 200 * HOUR)) throw fail(400, 'Reply times must be between 15 minutes and 200 hours.');
    set.targets[p] = minutes;
  }
  const days = Math.round(Number(body.autoSolveDays));
  if (!(days >= 0 && days <= 90)) throw fail(400, 'Choose between 0 and 90 days.');
  set.autoSolveDays = days;
  for (const flag of ['showTarget', 'lateReminders', 'shareEvenly']) set[flag] = Boolean(body[flag]);

  set.alertEmail = text(body.alertEmail, 254).toLowerCase();
  if (set.alertEmail && !EMAIL.test(set.alertEmail)) throw fail(400, 'Enter a valid email address.');

  const staff = await staffAt(deskId);
  const owners = (Array.isArray(body.topicOwners) ? body.topicOwners : []).filter((o) => o?.userId);
  const known = (o) => TOPICS.includes(o.topic) && mongoose.isValidObjectId(o.userId) && staff.some((s) => same(s._id, o.userId));
  // Someone who left the desk since the page was opened is dropped, not refused.
  set.topicOwners = [...new Map(owners.filter(known).map((o) => [o.topic, { topic: o.topic, user: o.userId }])).values()];

  await SupportDeskConfig.findOneAndUpdate({ rootAccountId: deskId }, { $set: set }, { upsert: true });
  return getConfig(user);
}

module.exports = { configFor, passOnTime, startClock, stopClock, pickAssignee, getConfig, putConfig };
