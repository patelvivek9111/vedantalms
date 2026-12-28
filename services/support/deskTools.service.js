const mongoose = require('mongoose');
const SupportRequest = require('../../models/support/supportRequest.model');
const SupportSavedReply = require('../../models/support/supportSavedReply.model');
const SupportPresence = require('../../models/support/supportPresence.model');
const Account = require('../../models/account.model');
const User = require('../../models/user.model');
const { permissionRole, roleLabel } = require('../../utils/roles');
const core = require('./support.service');
const notify = require('./supportNotify.service');
const { deskFilter, deskIdOf, escapeRegex, fail, fullName, isDeskLead, isPlatform, load, needText, same, staffOnly, text } = require('./supportShared');

const MAX_SAVED = 200;
const MAX_BULK = 50;
const MAX_EXPORT = 5000;
/** A little longer than two of the page's own check-ins, so one missed check does not hide someone. */
const HERE_MS = 45_000;

/* ---------- Saved replies ---------- */

const savedOut = (r) => ({ id: String(r._id), title: r.title, body: r.body, uses: r.uses });

async function listSaved(user) {
  const rows = await SupportSavedReply.find({ rootAccountId: deskIdOf(user) }).sort({ uses: -1, title: 1 }).limit(MAX_SAVED).lean();
  return rows.map(savedOut);
}

async function saveSaved(user, id, body = {}) {
  const rootAccountId = deskIdOf(user);
  const set = {
    title: needText(body.title, 100, 'Give the saved reply a name.'),
    body: needText(body.body, 5000, 'Write the reply.'),
    updatedBy: user._id,
  };
  if (id) {
    const row = mongoose.isValidObjectId(id) ? await SupportSavedReply.findOneAndUpdate({ _id: id, rootAccountId }, { $set: set }, { returnDocument: 'after' }).lean() : null;
    if (!row) throw fail(404, 'We could not find that saved reply.');
    return savedOut(row);
  }
  if ((await SupportSavedReply.countDocuments({ rootAccountId })) >= MAX_SAVED) throw fail(400, `A desk can keep up to ${MAX_SAVED} saved replies.`);
  return savedOut(await SupportSavedReply.create({ ...set, rootAccountId }));
}

async function removeSaved(user, id) {
  const rootAccountId = deskIdOf(user);
  const gone = mongoose.isValidObjectId(id) ? await SupportSavedReply.findOneAndDelete({ _id: id, rootAccountId }) : null;
  if (!gone) throw fail(404, 'We could not find that saved reply.');
  return { removed: true };
}

/* ---------- Working on several requests ---------- */

async function bulkUpdate(user, body = {}) {
  deskFilter(user);
  const ids = [...new Set(Array.isArray(body.ids) ? body.ids.map(String) : [])];
  if (ids.length === 0) throw fail(400, 'Choose at least one request.');
  if (ids.length > MAX_BULK) throw fail(400, `Change up to ${MAX_BULK} requests at a time.`);
  const change = {};
  for (const key of ['status', 'priority', 'topic', 'assigneeId', 'addTag']) if (body.change?.[key] !== undefined) change[key] = body.change[key];
  if (Object.keys(change).length === 0) throw fail(400, 'Choose what to change.');
  const failed = [];
  for (const id of ids) {
    try {
      await core.updateRequest(user, id, change);
    } catch (err) {
      if (!err.status) throw err;
      failed.push({ id, message: err.message });
    }
  }
  return { done: ids.length - failed.length, failed };
}

/** Joins a request into another one from the same person. Messages move over and the first one closes. */
async function mergeRequest(user, id, body = {}) {
  if (same(id, body.intoId)) throw fail(400, 'Choose a different request.');
  const [from, into] = await Promise.all([load(user, id), load(user, body.intoId)]);
  staffOnly(from.viewer);
  staffOnly(into.viewer);
  const a = from.request;
  const b = into.request;
  core.notMerged(a);
  core.notMerged(b);
  const samePerson = a.requester ? same(a.requester, b.requester) : !b.requester && a.guest?.email && a.guest.email === b.guest?.email;
  if (!samePerson) throw fail(400, 'Only requests from the same person can be joined.');
  if (a.level !== b.level) throw fail(400, 'These requests are at different desks. Bring them to the same desk first.');
  if (a.messages.length + b.messages.length + 1 > SupportRequest.MAX_MESSAGES) throw fail(400, 'Together these requests have too many messages to join.');

  const wasOpen = a.status === 'open';
  const waitingSince = a.waitingSince;
  core.addMessage(b, { from: 'system', body: `Request ${a.number} was joined with this one: ${a.subject}` });
  for (const m of a.messages) b.messages.push({ ...m.toObject(), _id: new mongoose.Types.ObjectId() });
  core.record(b, user, into.viewer, 'merged', `Request ${a.number}`);
  if (wasOpen && b.status !== 'open') await core.setStatus(b, 'open', { now: waitingSince || new Date() });

  await core.save(b);
  core.addMessage(a, { from: 'system', body: `Joined with request ${b.number}. The conversation goes on there.` });
  core.record(a, user, from.viewer, 'merged', `Into request ${b.number}`);
  a.mergedInto = b._id;
  await core.setStatus(a, 'solved');
  await core.save(a);
  return core.serialize(b, into.viewer);
}

/* ---------- Writing down a request for someone ---------- */

/** Who a request can be written down for: anyone at the school, or for MySl8te the admins of any school. */
function peopleFilter(user) {
  if (isPlatform(user)) return { role: 'admin' };
  return { rootAccountId: user.rootAccountId, role: { $nin: permissionRole(user) === 'admin' ? ['platform_admin'] : ['admin', 'platform_admin'] } };
}

async function findPeople(user, query = {}) {
  deskFilter(user);
  const words = text(query.q, 80).split(/\s+/).filter(Boolean).slice(0, 4);
  if (words.join('').length < 2) return [];
  const rows = await User.find({
    ...peopleFilter(user),
    _id: { $ne: user._id },
    accountStatus: { $ne: 'suspended' },
    $and: words.map((w) => {
      const rx = new RegExp(escapeRegex(w), 'i');
      return { $or: [{ firstName: rx }, { lastName: rx }, { email: rx }] };
    }),
  })
    .select('firstName lastName email role rootAccountId')
    .sort({ firstName: 1, lastName: 1 })
    .limit(8)
    .populate(isPlatform(user) ? { path: 'rootAccountId', select: 'name' } : [])
    .lean();
  return rows.map((p) => ({
    id: String(p._id),
    name: fullName(p),
    email: p.email,
    role: [roleLabel(p.role), isPlatform(user) ? p.rootAccountId?.name : ''].filter(Boolean).join(', '),
  }));
}

async function createFor(user, body = {}) {
  deskFilter(user);
  const person = mongoose.isValidObjectId(body.personId)
    ? await User.findOne({ ...peopleFilter(user), _id: { $eq: body.personId, $ne: user._id } }).select('firstName lastName email role rootAccountId')
    : null;
  if (!person) throw fail(400, 'Choose the person who needs help.');
  const form = core.readForm(body);
  const side = isPlatform(user) ? 'platform' : 'school';
  const role = permissionRole(person) === 'admin' ? 'admin' : person.role;
  const request = await core.open({
    rootAccountId: person.rootAccountId || null,
    requester: person._id,
    requesterRole: role,
    askerEmail: person.email,
    loggedBy: fullName(user),
    topic: form.topic,
    impact: form.impact,
    priority: form.priority,
    subject: form.subject,
    level: side,
    assignee: user._id,
    messages: [{ authorName: fullName(person), from: 'requester', body: form.message }],
    history: [{ byName: fullName(user), side, what: 'logged', to: fullName(person) }],
  });
  notify.inBackground(() => notify.tellRequester(request, { title: 'A help request was opened for you', eventKey: `logged:${request._id}` }));
  return core.serialize(request, side);
}

/* ---------- Who else is here ---------- */

/** A light check the open page makes: has anything changed, and is someone else on it? */
async function pulse(user, id, body = {}) {
  const { request, viewer } = await load(user, id, { slim: true });
  if (viewer === 'requester') return { version: request.__v, others: [] };
  if (body.leaving === true) {
    await SupportPresence.deleteOne({ request: request._id, user: user._id });
    return { version: request.__v, others: [] };
  }
  const set = { name: fullName(user), side: viewer, typing: body.typing === true, at: new Date() };
  await SupportPresence.updateOne({ request: request._id, user: user._id }, { $set: set }, { upsert: true }).catch((err) => {
    // Two tabs of one person can both try to add the row.
    if (err.code !== 11000) throw err;
  });
  const others = await SupportPresence.find({ request: request._id, user: { $ne: user._id }, side: viewer, at: { $gt: new Date(Date.now() - HERE_MS) } })
    .sort({ name: 1 })
    .limit(5)
    .lean();
  return { version: request.__v, others: others.map((o) => ({ name: o.name, typing: o.typing })) };
}

/* ---------- Export ---------- */

/** Quotes a value, and stops spreadsheets from running text that looks like a formula. */
function csvCell(value) {
  let v = value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
}

async function exportDesk(user, query) {
  const { filter, sort } = core.deskQuery(user, query);
  const rows = await core.findRows(filter, sort).limit(MAX_EXPORT);
  const head = ['Number', 'Summary', 'From', 'Role', 'School', 'Topic', 'Priority', 'Status', 'Answering', 'Tags', 'Sent', 'Reply due', 'First reply', 'Solved', 'Rating'];
  const lines = rows.map((r) => {
    const o = core.deskRow(r);
    const rating = typeof r.rating?.good === 'boolean' ? (r.rating.good ? 'Good' : 'Not good') : '';
    return [o.number, o.subject, o.from, o.role, o.school, o.topic, o.priority, o.status, o.assignee, o.tags.join(', '), o.createdAt, o.dueAt, r.firstReplyAt, o.solvedAt, rating];
  });
  return `\uFEFF${[head, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/* ---------- Reports ---------- */

const DAY = 24 * 60 * 60 * 1000;
const MAX_REPORT_ROWS = 50_000;

function median(values) {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}

function readRange(query) {
  const from = new Date(String(query.from || ''));
  const to = new Date(String(query.to || ''));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw fail(400, 'Choose a start date before the end date.');
  if (to - from > 370 * DAY) throw fail(400, 'Choose a period of up to one year.');
  return { from, to };
}

async function totalsFor(scope, from, to) {
  const inRange = { $gte: from, $lt: to };
  const [asked, solved] = await Promise.all([
    SupportRequest.find({ ...scope, createdAt: inRange, mergedInto: null })
      .select('createdAt topic assignee firstReplyAt firstReplyDueAt firstReplyMinutes rating.good')
      .limit(MAX_REPORT_ROWS)
      .lean(),
    SupportRequest.find({ ...scope, solvedAt: inRange, mergedInto: null }).select('createdAt solvedAt assignee').limit(MAX_REPORT_ROWS).lean(),
  ]);
  const now = new Date();
  // A request that is still unanswered but not yet due is neither on time nor late.
  const judged = asked.filter((r) => r.firstReplyDueAt && (r.firstReplyAt || r.firstReplyDueAt < now));
  const onTime = judged.filter((r) => r.firstReplyAt && r.firstReplyAt <= r.firstReplyDueAt).length;
  const rated = asked.filter((r) => typeof r.rating?.good === 'boolean');
  return {
    asked,
    solved,
    totals: {
      asked: asked.length,
      solved: solved.length,
      firstReplyMinutes: median(asked.filter((r) => r.firstReplyMinutes !== null && r.firstReplyMinutes !== undefined).map((r) => r.firstReplyMinutes)),
      onTime: judged.length ? Math.round((onTime / judged.length) * 100) : null,
      solveMinutes: median(solved.map((r) => (r.solvedAt - r.createdAt) / 60_000)),
      rated: rated.length,
      good: rated.filter((r) => r.rating.good).length,
    },
  };
}

async function schoolTotals(from, to) {
  const now = new Date();
  const inRange = { $and: [{ $gte: ['$createdAt', from] }, { $lt: ['$createdAt', to] }] };
  const rows = await SupportRequest.aggregate([
    { $match: { rootAccountId: { $ne: null }, mergedInto: null, $or: [{ createdAt: { $gte: from, $lt: to } }, { status: 'open' }] } },
    {
      $group: {
        _id: '$rootAccountId',
        asked: { $sum: { $cond: [inRange, 1, 0] } },
        passedOn: { $sum: { $cond: [{ $and: [inRange, { $ne: ['$escalatedAt', null] }] }, 1, 0] } },
        open: { $sum: { $cond: [{ $eq: ['$status', 'open'] }, 1, 0] } },
        late: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'open'] }, { $ne: ['$dueAt', null] }, { $lt: ['$dueAt', now] }] }, 1, 0] } },
      },
    },
    { $sort: { asked: -1, open: -1, _id: 1 } },
    { $limit: 500 },
  ]);
  const names = new Map((await Account.find({ _id: { $in: rows.map((r) => r._id) } }).select('name').lean()).map((a) => [String(a._id), a.name]));
  return rows.map(({ _id, ...n }) => ({ id: String(_id), name: names.get(String(_id)) || 'Removed school', ...n }));
}

/** Numbers for a period beside the period of the same length before it. */
async function report(user, query = {}) {
  const base = deskFilter(user);
  const { from, to } = readRange(query);
  const [now, before, open, late] = await Promise.all([
    totalsFor(base, from, to),
    totalsFor(base, new Date(from - (to - from)), from),
    SupportRequest.countDocuments({ ...base, status: 'open' }),
    SupportRequest.countDocuments({ ...base, status: 'open', dueAt: { $lt: new Date() } }),
  ]);
  const topics = new Map();
  for (const r of now.asked) topics.set(r.topic, (topics.get(r.topic) || 0) + 1);

  let people = null;
  if (isDeskLead(user)) {
    const byId = new Map();
    const row = (id) => byId.get(String(id)) || byId.set(String(id), { solved: 0, replies: [], good: 0, rated: 0 }).get(String(id));
    for (const r of now.solved) if (r.assignee) row(r.assignee).solved += 1;
    for (const r of now.asked) {
      if (!r.assignee) continue;
      const p = row(r.assignee);
      if (typeof r.firstReplyMinutes === 'number') p.replies.push(r.firstReplyMinutes);
      if (typeof r.rating?.good === 'boolean') {
        p.rated += 1;
        if (r.rating.good) p.good += 1;
      }
    }
    const users = await User.find({ _id: { $in: [...byId.keys()] } }).select('firstName lastName').lean();
    people = users
      .map((p) => ({ id: String(p._id), name: fullName(p), ...byId.get(String(p._id)) }))
      .map(({ replies, ...p }) => ({ ...p, firstReplyMinutes: median(replies) }))
      .sort((a, b) => b.solved - a.solved || a.name.localeCompare(b.name));
  }
  return {
    from,
    to,
    open,
    late,
    totals: now.totals,
    before: before.totals,
    // Times, not days: the page groups them by day in the reader's own time zone.
    askedAt: now.asked.map((r) => r.createdAt.getTime()),
    solvedAt: now.solved.map((r) => r.solvedAt.getTime()),
    topics: [...topics].map(([topic, n]) => ({ topic, n })).sort((a, b) => b.n - a.n),
    people,
    schools: isPlatform(user) ? await schoolTotals(from, to) : null,
  };
}

module.exports = {
  listSaved, saveSaved, removeSaved, bulkUpdate, mergeRequest, findPeople, createFor, pulse, exportDesk, report,
};
