const SupportRequest = require('../../models/support/supportRequest.model');
const SupportCounter = require('../../models/support/supportCounter.model');
const User = require('../../models/user.model');
const core = require('./support.service');
const notify = require('./supportNotify.service');
const { configFor, passOnTime, startClock } = require('./deskConfig.service');
const { deskOf } = require('./supportShared');

const EVERY_MS = 5 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const BATCH = 200;

/** Reads each desk's settings once per sweep. */
function configs() {
  const cache = new Map();
  return (request) => {
    const id = deskOf(request);
    const key = String(id);
    if (!cache.has(key)) cache.set(key, configFor(id));
    return cache.get(key);
  };
}

/** Gives MySl8te the requests that schools left late for too long. */
async function passOnLate(now) {
  // Never due before the reply itself, so `dueAt` lets this use an index.
  const rows = await SupportRequest.find({ level: 'school', status: 'open', dueAt: { $lt: now }, passOnAt: { $lte: now } }).select('_id').limit(BATCH).lean();
  let passed = 0;
  for (const row of rows) {
    try {
      if (await core.passOnLate(row._id, now)) passed += 1;
    } catch (err) {
      if (!err.status) throw err; // Otherwise it changed a moment ago. The next sweep looks again.
    }
  }
  return passed;
}

/** One reminder for each late reply, to whoever is answering, or the whole desk when nobody is. */
async function remindLate(now, configOf) {
  const rows = await SupportRequest.find({ status: 'open', dueAt: { $lt: now }, lateTold: { $ne: true } }).select('-messages -history').limit(BATCH).lean();
  let told = 0;
  for (const request of rows) {
    // Marking first means two servers, or two sweeps, cannot both send it.
    const { modifiedCount } = await SupportRequest.updateOne({ _id: request._id, status: 'open', lateTold: { $ne: true } }, { $set: { lateTold: true } }, { timestamps: false });
    if (!modifiedCount || !(await configOf(request)).lateReminders) continue;
    await notify.tellDesk(request, { title: 'A help request is late for a reply', eventKey: `late:${request._id}:${request.dueAt.getTime()}` });
    told += 1;
  }
  return told;
}

/** Closes answered requests nobody came back to. A reply opens them again. */
async function closeQuiet(now, configOf) {
  const schools = await SupportRequest.distinct('rootAccountId', { status: 'waiting', level: 'school' });
  const desks = [{ level: 'platform' }, ...schools.map((id) => ({ level: 'school', rootAccountId: id }))];
  let closed = 0;
  for (const desk of desks) closed += await closeQuietAt(desk, (await configOf(desk)).autoSolveDays, now);
  return closed;
}

async function closeQuietAt(desk, days, now) {
  if (!days) return 0;
  const quiet = { $lt: new Date(now - days * DAY) };
  const rows = await SupportRequest.find({ ...desk, status: 'waiting', lastActivityAt: quiet }).select('_id').limit(BATCH).lean();
  let closed = 0;
  for (const row of rows) {
    const request = await SupportRequest.findById(row._id);
    if (request?.status !== 'waiting') continue;
    try {
      core.addMessage(request, { from: 'system', body: `Closed after ${days} ${days === 1 ? 'day' : 'days'} without a reply` });
      await core.setStatus(request, 'solved', { now: new Date(now) });
      await core.save(request);
    } catch (err) {
      if (err.status) continue; // Changed a moment ago, or full. The next sweep looks again.
      throw err;
    }
    await notify.tellRequester(request, { title: 'Your help request was closed. Reply if you still need help', eventKey: `quiet:${request._id}:${now.getTime()}` });
    closed += 1;
  }
  return closed;
}

/** On the first days of a month, tells school admins their report for the last one is ready. */
async function announceReports(now) {
  if (now.getUTCDate() > 3) return 0;
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const schools = (await SupportRequest.distinct('rootAccountId', { createdAt: { $gte: from, $lt: to } })).filter(Boolean);
  const month = from.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  let told = 0;
  for (const id of schools) {
    // Kept for good, so a restarted server does not send the same notice again.
    const { upsertedCount } = await SupportCounter.updateOne({ _id: `report:${id}:${from.toISOString().slice(0, 7)}` }, { $setOnInsert: { value: 1 } }, { upsert: true });
    if (!upsertedCount) continue;
    told += 1;
    const admins = await User.find({ rootAccountId: id, role: 'admin', accountStatus: { $ne: 'suspended' } }).select('_id').limit(30).lean();
    await notify.notifyUsers(admins.map((a) => a._id), {
      title: `Help desk report for ${month}`,
      message: 'See how many people asked for help and how fast they got a reply.',
      link: '/help/desk?area=reports&period=last-month',
      eventKey: `report:${id}:${from.toISOString().slice(0, 7)}`,
    });
  }
  return told;
}

/** Fills in the fields that requests from before reply times existed do not have. */
async function fillOld(configOf) {
  const rows = await SupportRequest.find({ $or: [{ search: '' }, { search: { $exists: false } }] }).limit(BATCH);
  for (const request of rows) {
    if (!request.askerEmail && request.requester) request.askerEmail = (await User.findById(request.requester).select('email').lean())?.email || '';
    if (request.status === 'open' && !request.waitingSince) await startClock(request, new Date(), await configOf(request));
    await core.save(request).catch((err) => {
      if (!err.status) throw err;
    });
  }
  // Requests that were already waiting before late ones went to MySl8te by themselves.
  const waiting = await SupportRequest.find({ level: 'school', status: 'open', dueAt: { $ne: null }, passOnAt: null }).select('rootAccountId level dueAt').limit(BATCH).lean();
  for (const request of waiting) {
    const passOnAt = passOnTime(request, await configOf(request));
    await SupportRequest.updateOne({ _id: request._id, dueAt: request.dueAt, passOnAt: null }, { $set: { passOnAt } }, { timestamps: false });
  }
  return rows.length;
}

let announcedFor = '';

async function sweep(now = new Date()) {
  const configOf = configs();
  const filled = await fillOld(configOf);
  const passedOn = await passOnLate(now);
  const late = await remindLate(now, configOf);
  const closed = await closeQuiet(now, configOf);
  const today = now.toISOString().slice(0, 10);
  if (announcedFor !== today) {
    await announceReports(now);
    announcedFor = today;
  }
  return { filled, passedOn, late, closed };
}

let last = 0;

/** Sweeps when one is due. Opening the desk calls this too, because a sleeping server runs no timers. */
function sweepIfDue() {
  if (process.env.NODE_ENV === 'test' || Date.now() - last < EVERY_MS) return;
  last = Date.now();
  sweep().catch((err) => console.error('Help desk sweep failed:', err.message));
}

function startSupportSweep() {
  sweepIfDue();
  setInterval(sweepIfDue, EVERY_MS + 1000).unref();
}

module.exports = { sweep, sweepIfDue, startSupportSweep, announceReports };
