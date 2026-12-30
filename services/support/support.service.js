const mongoose = require('mongoose');
const SupportRequest = require('../../models/support/supportRequest.model');
const SupportCounter = require('../../models/support/supportCounter.model');
const SupportSettings = require('../../models/support/supportSettings.model');
const SupportNotice = require('../../models/support/supportNotice.model');
const SupportSavedReply = require('../../models/support/supportSavedReply.model');
const HelpFeedback = require('../../models/support/helpFeedback.model');
const Account = require('../../models/account.model');
const FileAsset = require('../../models/fileAsset.model');
const User = require('../../models/user.model');
const { permissionRole, roleLabel } = require('../../utils/roles');
const notify = require('./supportNotify.service');
const { configFor, pickAssignee, startClock, stopClock } = require('./deskConfig.service');
const { workingMinutesBetween } = require('./workingTime');
const {
  EMAIL, deskFilter, deskOf, escapeRegex, fail, fullName, isDesk, isPlatform, load, needText, same, staffAt, staffOnly, text,
} = require('./supportShared');

const { TOPICS, STATUSES, IMPACTS, PRIORITIES, MAX_MESSAGES, MAX_HISTORY } = SupportRequest;
const PAGE_SIZE = 25;
const MAX_TAGS = 8;
/** A person's own words about how much a problem affects them set the first priority. */
const PRIORITY_FOR = Object.freeze({ many: 'urgent', blocked: 'high', question: 'normal' });
const FILE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

/** A person's other requests, as far as this desk may see them. */
async function othersFrom(doc, viewer) {
  const who = doc.requester ? { requester: doc.requester } : { requester: null, 'guest.email': doc.guest?.email || '-' };
  const scope = viewer === 'platform' ? { level: 'platform' } : { rootAccountId: doc.rootAccountId };
  const filter = { ...who, ...scope, _id: { $ne: doc._id } };
  const latest = (status) =>
    SupportRequest.find({ ...filter, status }).select('number subject status level mergedInto').sort({ lastActivityAt: -1 }).limit(5).lean();
  const [active, solved, total] = await Promise.all([latest({ $ne: 'solved' }), latest('solved'), SupportRequest.countDocuments(filter)]);
  const rows = [...active, ...solved].slice(0, 5);
  return {
    total,
    recent: rows.map((o) => ({ id: String(o._id), number: o.number, subject: o.subject, status: o.status, canMerge: o.status !== 'solved' && !o.mergedInto && o.level === doc.level })),
  };
}

const ratingOut = (rating) => (typeof rating?.good === 'boolean' ? { good: rating.good, comment: rating.comment || '' } : null);

async function serialize(request, viewer) {
  const doc = request.toObject ? request.toObject() : request;
  const staff = viewer === 'school' || viewer === 'platform';
  const messages = doc.messages.filter((m) => {
    if (!m.internal) return true;
    // MySl8te's own notes stay with MySl8te; a school's notes go along when it passes a request on.
    return viewer === 'platform' || (viewer === 'school' && m.from !== 'platform');
  });
  const fileIds = messages.flatMap((m) => m.files || []);
  const [files, account, requester, assignee, target, others, config] = await Promise.all([
    fileIds.length ? FileAsset.find({ _id: { $in: fileIds }, isDeleted: false }).select('originalName mimeType size').lean() : [],
    doc.rootAccountId ? Account.findById(doc.rootAccountId).select('name code').lean() : null,
    staff && doc.requester ? User.findById(doc.requester).select('firstName lastName email role').lean() : null,
    staff && doc.assignee ? User.findById(doc.assignee).select('firstName lastName').lean() : null,
    doc.mergedInto ? SupportRequest.findById(doc.mergedInto).select('number').lean() : null,
    staff ? othersFrom(doc, viewer) : null,
    !staff && doc.dueAt ? configFor(deskOf(doc)) : null,
  ]);
  const fileById = new Map(files.map((f) => [String(f._id), f]));
  return {
    id: String(doc._id),
    number: doc.number,
    subject: doc.subject,
    topic: doc.topic,
    impact: doc.impact,
    status: doc.status,
    level: doc.level,
    escalatedAt: doc.escalatedAt,
    solvedAt: doc.solvedAt,
    createdAt: doc.createdAt,
    lastActivityAt: doc.lastActivityAt,
    school: account ? { name: account.name, code: account.code } : null,
    viewer,
    version: doc.__v,
    // A signed-out person's link opens one request, so they only get the number of the joined one.
    mergedInto: target ? { number: target.number, id: doc.requester || staff ? String(target._id) : null } : null,
    rating: ratingOut(doc.rating),
    replyBy: config?.showTarget && doc.dueAt > new Date() ? doc.dueAt : null,
    messages: messages.map((m) => ({
      id: String(m._id),
      from: m.from,
      authorName: m.authorName,
      body: m.body,
      internal: m.internal,
      createdAt: m.createdAt,
      files: (m.files || [])
        .map((id) => fileById.get(String(id)))
        .filter(Boolean)
        .map((f) => ({ id: String(f._id), name: f.originalName, type: f.mimeType, size: f.size })),
    })),
    ...(staff && {
      requester: requester
        ? { name: fullName(requester), email: requester.email, role: roleLabel(requester.role), signedIn: true }
        : { name: doc.guest?.name || 'Removed account', email: doc.guest?.email || '', role: doc.guest?.email ? '' : roleLabel(doc.requesterRole), signedIn: !doc.guest?.email },
      assignee: assignee ? { id: String(assignee._id), name: fullName(assignee) } : null,
      context: doc.context || {},
      priority: doc.priority,
      tags: doc.tags || [],
      dueAt: doc.dueAt,
      loggedBy: doc.loggedBy || '',
      history: (doc.history || []).filter((h) => viewer === 'platform' || h.side !== 'platform').map(({ at, byName, what, to }) => ({ at, byName, what, to })),
      others,
    }),
  };
}

const pageOf = (query) => Math.max(1, Math.min(10_000, parseInt(query.page, 10) || 1));
const pagesOf = (total) => Math.max(1, Math.ceil(total / PAGE_SIZE));

function summary(doc) {
  return {
    id: String(doc._id),
    number: doc.number,
    subject: doc.subject,
    topic: doc.topic,
    impact: doc.impact,
    status: doc.status,
    level: doc.level,
    createdAt: doc.createdAt,
    lastActivityAt: doc.lastActivityAt,
  };
}

async function storeFiles(user, files, meta) {
  if (!files?.length) return [];
  if (files.some((f) => !FILE_TYPES.has(f.mimetype))) {
    throw fail(400, 'Attach a picture, PDF, Word, Excel, CSV or text file.');
  }
  const { createFileAsset } = require('../fileAsset.service');
  const ids = [];
  for (const file of files) {
    const asset = await createFileAsset({
      file,
      uploadedBy: user,
      category: 'message',
      visibility: 'private',
      accessScope: { ownerOnly: true },
      skipLifecycleCheck: true,
      metadata: { ...meta, purpose: 'support' },
    });
    ids.push(asset._id);
  }
  return ids;
}

/** A school's own desk answers first when it has someone else to answer; MySl8te otherwise. */
async function firstLevel(rootAccountId, role, askerId = null) {
  if (!rootAccountId || role === 'admin' || role === 'platform_admin') return 'platform';
  const staff = await staffAt(rootAccountId);
  return staff.some((s) => !same(s._id, askerId)) ? 'school' : 'platform';
}

function readForm(body = {}) {
  if (!TOPICS.includes(body.topic)) throw fail(400, 'Choose what this is about.');
  const impact = IMPACTS.includes(body.impact) ? body.impact : 'question';
  return {
    topic: body.topic,
    impact,
    priority: PRIORITY_FOR[impact],
    subject: needText(body.subject, 160, 'Write a short summary.'),
    message: needText(body.message, 5000, 'Tell us what happened.'),
    context: { page: text(body.page, 300), browser: text(body.browser, 300), screen: text(body.screen, 40) },
  };
}

/** Numbers, times and assigns a new request by the rules of the desk it goes to, then saves it. */
async function open(fields) {
  const request = new SupportRequest({ ...fields, number: await SupportCounter.next() });
  const config = await configFor(deskOf(request));
  await startClock(request, new Date(), config);
  if (!request.assignee) request.assignee = (await pickAssignee(request, config))?._id || null;
  await request.save();
  return request;
}

async function createRequest(user, body, files = [], meta = {}) {
  const form = readForm(body);
  const role = permissionRole(user) === 'admin' ? 'admin' : user.role;
  const level = await firstLevel(user.rootAccountId, role, user._id);
  const fileIds = await storeFiles(user, files, meta);
  const request = await open({
    rootAccountId: user.rootAccountId || null,
    requester: user._id,
    requesterRole: role,
    askerEmail: user.email,
    topic: form.topic,
    impact: form.impact,
    priority: form.priority,
    subject: form.subject,
    level,
    messages: [{ author: user._id, authorName: fullName(user), from: 'requester', body: form.message, files: fileIds }],
    context: form.context,
  });
  notify.inBackground(() => notify.tellDesk(request, { title: 'New help request', eventKey: `new:${request._id}`, actorId: user._id }));
  return serialize(request, 'requester');
}

async function createGuestRequest(body = {}) {
  const form = readForm(body);
  const name = needText(body.name, 120, 'Enter your name.');
  const email = needText(body.email, 254, 'Enter your email address.').toLowerCase();
  if (!EMAIL.test(email)) throw fail(400, 'Enter a valid email address.');
  let account = null;
  if (body.schoolCode) {
    account = await require('../tenancy/institutionDirectory.service').findRootAccountByCode(text(body.schoolCode, 60));
    if (!account) throw fail(400, 'We could not find that school. Search for it again.');
  }
  const request = await open({
    rootAccountId: account?._id || null,
    guest: { name, email },
    topic: form.topic,
    impact: form.impact,
    priority: form.priority,
    subject: form.subject,
    level: await firstLevel(account?._id, 'guest'),
    messages: [{ authorName: name, from: 'requester', body: form.message }],
    context: form.context,
  });
  notify.inBackground(async () => {
    await notify.tellRequester(request, { title: 'We have your help request', eventKey: `got:${request._id}` });
    await notify.tellDesk(request, { title: 'New help request', eventKey: `new:${request._id}` });
  });
  return { number: request.number, token: notify.guestTokenFor(request._id), level: request.level, school: account?.name || null };
}

async function guestRequest(token) {
  const id = notify.readGuestToken(token);
  const request = id ? await SupportRequest.findOne({ _id: id, requester: null }) : null;
  if (!request) throw fail(404, 'This link does not open a request. Check that you copied all of it.');
  return request;
}

const getGuestRequest = async (token) => serialize(await guestRequest(token), 'requester');

/** A person's own requests, newest activity first. */
async function listMine(user, query = {}) {
  const page = pageOf(query);
  const filter = { requester: user._id };
  if (query.show === 'open') filter.status = { $ne: 'solved' };
  if (query.show === 'solved') filter.status = 'solved';
  const q = text(query.q, 100);
  if (q) filter.search = new RegExp(escapeRegex(q.toLowerCase()));
  const [rows, total, all] = await Promise.all([
    SupportRequest.find(filter).select('-messages -history').sort({ lastActivityAt: -1, _id: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
    SupportRequest.countDocuments(filter),
    SupportRequest.countDocuments({ requester: user._id }),
  ]);
  return { page, pages: pagesOf(total), total, all, requests: rows.map(summary) };
}

const getRequest = async (user, id) => {
  const { request, viewer } = await load(user, id);
  return serialize(request, viewer);
};

function addMessage(request, message) {
  if (request.messages.length >= MAX_MESSAGES) {
    throw fail(400, 'This request has reached its message limit. Start a new request and mention this number.');
  }
  request.messages.push(message);
  request.lastActivityAt = new Date();
}

/** Notes a change for the staff timeline. */
function record(request, user, side, what, to = '') {
  if (request.history.length < MAX_HISTORY) request.history.push({ byName: user ? fullName(user) : '', side, what, to: String(to).slice(0, 300) });
}

/** Moves a request to a status and starts or stops the wait for a reply to match. */
async function setStatus(request, status, { now = new Date(), config = null } = {}) {
  if (status !== 'solved') request.solvedAt = null;
  else if (request.status !== 'solved') request.solvedAt = now;
  request.status = status;
  if (status !== 'open') stopClock(request);
  // Someone who writes twice has been waiting since the first message.
  else if (!request.waitingSince) await startClock(request, now, config);
}

/** Saves only if nobody changed the request in between, so two replies cannot overwrite each other. */
async function save(request) {
  request.increment();
  try {
    await request.save();
  } catch (err) {
    if (err.name === 'VersionError') throw fail(409, 'Someone else just updated this request. Reload it and try again.');
    throw err;
  }
}

const lastKey = (request) => `msg:${request.messages[request.messages.length - 1]._id}`;

function notMerged(request) {
  if (request.mergedInto) throw fail(400, 'This request was joined with another one. Write there instead.');
}

async function requesterReply(request, { user = null, body, solved, files = [], meta }) {
  notMerged(request);
  if (solved === true || solved === 'true') {
    if (text(body, 5000)) addMessage(request, { author: user?._id, authorName: user ? fullName(user) : request.guest.name, from: 'requester', body: text(body, 5000) });
    await setStatus(request, 'solved');
    request.lastActivityAt = new Date();
    await save(request);
    return serialize(request, 'requester');
  }
  const message = needText(body, 5000, 'Write a message first.');
  const fileIds = user ? await storeFiles(user, files, meta) : [];
  addMessage(request, { author: user?._id, authorName: user ? fullName(user) : request.guest.name, from: 'requester', body: message, files: fileIds });
  await setStatus(request, 'open');
  await save(request);
  notify.inBackground(() => notify.tellDesk(request, { title: 'New reply on a help request', eventKey: lastKey(request), actorId: user?._id }));
  return serialize(request, 'requester');
}

async function guestReply(token, body = {}) {
  return requesterReply(await guestRequest(token), { body: body.body, solved: body.solved });
}

const countUse = (user, savedReplyId) =>
  SupportSavedReply.updateOne({ _id: savedReplyId, rootAccountId: isPlatform(user) ? null : user.rootAccountId }, { $inc: { uses: 1 } });

async function reply(user, id, body = {}, files = [], meta = {}) {
  const { request, viewer } = await load(user, id);
  if (viewer === 'requester') return requesterReply(request, { user, body: body.body, solved: body.solved, files, meta });

  notMerged(request);
  const internal = body.internal === true || body.internal === 'true';
  const message = needText(body.body, 5000, 'Write a message first.');
  const status = body.status || (internal ? request.status : 'waiting');
  if (!STATUSES.includes(status)) throw fail(400, 'Choose a status from the list.');
  const fileIds = await storeFiles(user, files, meta);
  addMessage(request, { author: user._id, authorName: fullName(user), from: viewer, body: message, internal, files: fileIds });
  if (!internal) {
    const now = new Date();
    const config = await configFor(deskOf(request));
    if (!request.assignee) request.assignee = user._id;
    if (!request.firstReplyAt) {
      request.firstReplyAt = now;
      request.firstReplyMinutes = workingMinutesBetween(request.createdAt, now, config);
    }
    stopClock(request);
    await setStatus(request, status, { now, config });
    if (body.savedReplyId && mongoose.isValidObjectId(body.savedReplyId)) await countUse(user, body.savedReplyId);
  } else if (status !== request.status) await setStatus(request, status);
  await save(request);
  if (!internal) {
    const title = status === 'solved' ? 'Your help request was answered and marked solved' : 'You have a reply to your help request';
    notify.inBackground(() => notify.tellRequester(request, { title, eventKey: lastKey(request) }));
  }
  return serialize(request, viewer);
}

const STATUS_WORDS = { open: 'Needs a reply', waiting: 'Waiting for them', solved: 'Solved' };

function readTags(tags) {
  if (!Array.isArray(tags)) throw fail(400, 'Check the tags and try again.');
  const clean = [...new Set(tags.map((t) => text(t, 60).toLowerCase().replace(/\s+/g, ' ')).filter(Boolean))];
  if (clean.length > MAX_TAGS) throw fail(400, `A request can have up to ${MAX_TAGS} tags.`);
  if (clean.some((t) => t.length > 30)) throw fail(400, 'Keep each tag to 30 characters.');
  return clean;
}

async function updateRequest(user, id, body = {}) {
  const { request, viewer } = await load(user, id);
  staffOnly(viewer);
  notMerged(request);
  let solvedNow = false;
  let handedTo = null;
  if (body.topic !== undefined && body.topic !== request.topic) {
    if (!TOPICS.includes(body.topic)) throw fail(400, 'Choose a topic from the list.');
    request.topic = body.topic;
    record(request, user, viewer, 'topic', body.topic);
  }
  if (body.priority !== undefined && body.priority !== request.priority) {
    if (!PRIORITIES.includes(body.priority)) throw fail(400, 'Choose a priority from the list.');
    request.priority = body.priority;
    record(request, user, viewer, 'priority', body.priority);
    if (request.waitingSince) await startClock(request, request.waitingSince);
  }
  if (body.tags !== undefined || body.addTag !== undefined) {
    const tags = readTags(body.tags !== undefined ? body.tags : [...request.tags, body.addTag]);
    if (tags.join() !== request.tags.join()) {
      request.tags = tags;
      record(request, user, viewer, 'tags', tags.join(', '));
    }
  }
  if (body.status !== undefined && body.status !== request.status) {
    if (!STATUSES.includes(body.status)) throw fail(400, 'Choose a status from the list.');
    solvedNow = body.status === 'solved';
    await setStatus(request, body.status);
    record(request, user, viewer, 'status', STATUS_WORDS[body.status]);
  }
  if (body.assigneeId !== undefined && String(body.assigneeId || '') !== String(request.assignee || '')) {
    let name = '';
    if (body.assigneeId) {
      const person = (await listStaff(request)).find((s) => s.id === String(body.assigneeId));
      if (!person) throw fail(400, 'That person cannot answer this request.');
      name = person.name;
      if (!same(body.assigneeId, user._id)) handedTo = body.assigneeId;
    }
    request.assignee = body.assigneeId || null;
    record(request, user, viewer, 'assignee', name);
  }
  if (!request.isModified()) return serialize(request, viewer);
  await save(request);
  notify.inBackground(async () => {
    if (solvedNow) await notify.tellRequester(request, { title: 'Your help request was marked solved', eventKey: `solved:${request._id}:${request.solvedAt.getTime()}` });
    if (handedTo) await notify.tellPeople([handedTo], request, { title: `${fullName(user)} asked you to answer a help request`, eventKey: `handed:${request._id}:${request.__v}` });
  });
  return serialize(request, viewer);
}

async function rate(request, body = {}) {
  if (request.status !== 'solved') throw fail(400, 'You can rate a request once it is solved.');
  notMerged(request);
  if (typeof body.good !== 'boolean') throw fail(400, 'Choose yes or no.');
  request.rating = { good: body.good, comment: text(body.comment, 1000), at: new Date() };
  await save(request);
  return serialize(request, 'requester');
}

async function rateRequest(user, id, body) {
  const { request, viewer } = await load(user, id);
  if (viewer !== 'requester') throw fail(403, 'Only the person who asked can rate the answer.');
  return rate(request, body);
}

const rateGuest = async (token, body) => rate(await guestRequest(token), body);

async function handOver(request, to, { now = new Date(), by = 'school' } = {}) {
  request.level = to;
  request.assignee = null;
  if (to === 'platform') {
    request.escalatedAt = now;
    request.escalatedBy = by;
  }
  // The other desk has its own hours and reply times, so its wait starts now.
  stopClock(request);
  await setStatus(request, 'open', { now });
  request.assignee = (await pickAssignee(request))?._id || null;
  await save(request);
}

/** Gives MySl8te a request the school left late for too long. False when that is no longer needed. */
async function passOnLate(id, now) {
  const request = await SupportRequest.findById(id);
  if (request?.status !== 'open' || request.level !== 'school' || !request.passOnAt || request.passOnAt > now) return false;
  // A full request still has to move, even without a line about it.
  if (request.messages.length < MAX_MESSAGES) addMessage(request, { from: 'system', body: 'Sent to MySl8te because the school had not replied in time' });
  const eventKey = `passed:${request._id}:${request.passOnAt.getTime()}`;
  await handOver(request, 'platform', { now, by: 'late' });
  notify.inBackground(() => notify.tellDesk(request, { title: 'A school did not answer a help request in time', eventKey }));
  return true;
}

/** Passes a request between the school's desk and MySl8te. The note stays between the two desks. */
async function moveRequest(user, id, to, body = {}) {
  const { request, viewer } = await load(user, id);
  staffOnly(viewer);
  notMerged(request);
  if ((to === 'platform') !== (viewer === 'school') || request.level === to) throw fail(400, 'This request is already there.');
  if (to === 'school' && !request.rootAccountId) throw fail(400, 'This request is not from a school, so it cannot be sent to one.');
  if (to === 'school') {
    const staff = await staffAt(request.rootAccountId, { adminsOnly: request.requesterRole === 'admin' });
    if (!staff.some((s) => !same(s._id, request.requester))) throw fail(400, 'Nobody at the school can answer this request, so it has to stay here.');
  }
  const note = needText(body.note, 5000, to === 'platform' ? 'Tell MySl8te what you have tried.' : 'Tell the school what to do next.');
  // A note to the school must be readable by the school, so it is not marked as MySl8te's own.
  addMessage(request, { author: user._id, authorName: `${fullName(user)}${viewer === 'platform' ? ' (MySl8te)' : ''}`, from: 'school', body: note, internal: true });
  addMessage(request, { from: 'system', body: to === 'platform' ? 'Sent to MySl8te' : 'Sent back to the school' });
  await handOver(request, to);
  notify.inBackground(() =>
    notify.tellDesk(request, { title: to === 'platform' ? 'A school passed on a help request' : 'MySl8te sent back a help request', eventKey: lastKey(request), actorId: user._id })
  );
  return to === 'school' ? { id: String(request._id), moved: true } : serialize(request, viewer);
}

async function getFile(user, id, fileId) {
  const { request, viewer } = await load(user, id);
  const visible = request.messages.some(
    (m) =>
      m.files.some((f) => String(f) === String(fileId)) &&
      (!m.internal || viewer === 'platform' || (viewer === 'school' && m.from !== 'platform'))
  );
  const asset = visible ? await FileAsset.findOne({ _id: fileId, isDeleted: false }).lean() : null;
  if (!asset) throw fail(404, 'We could not find that file.');
  if (asset.scanStatus === 'unsafe') throw fail(403, 'This file was blocked by the virus check.');
  return asset;
}

const viewFilters = (user) => {
  const atDesk = isPlatform(user) ? {} : { level: 'school' };
  return {
    open: { ...atDesk, status: 'open' },
    ...(isPlatform(user) && { escalated: { escalatedAt: { $ne: null }, status: { $ne: 'solved' } } }),
    late: { ...atDesk, status: 'open', dueAt: { $lt: new Date() } },
    unassigned: { ...atDesk, status: 'open', assignee: null },
    mine: { assignee: user._id, status: { $ne: 'solved' } },
    waiting: { ...atDesk, status: 'waiting' },
    ...(isPlatform(user) ? {} : { platform: { level: 'platform', status: { $ne: 'solved' } } }),
    solved: { status: 'solved' },
    all: {},
  };
};
/** Totals beside these views would only ever grow, and counting them is slow on a busy desk. */
const UNCOUNTED = new Set(['solved', 'all']);
const SORTS = Object.freeze({
  due: { dueAt: 1, _id: 1 },
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  active: { lastActivityAt: -1, _id: -1 },
  priority: { rank: 1, dueAt: 1, _id: 1 },
});

/** The filter behind a desk list, from its address bar. */
function deskQuery(user, query = {}) {
  const base = deskFilter(user);
  const views = viewFilters(user);
  const view = Object.hasOwn(views, String(query.view)) ? String(query.view) : 'open';
  const and = [base, views[view]];
  if (TOPICS.includes(query.topic)) and.push({ topic: query.topic });
  if (PRIORITIES.includes(query.priority)) and.push({ priority: query.priority });
  if (query.assignee === 'none') and.push({ assignee: null });
  else if (query.assignee && mongoose.isValidObjectId(query.assignee)) and.push({ assignee: new mongoose.Types.ObjectId(String(query.assignee)) });
  if (isPlatform(user) && query.school && mongoose.isValidObjectId(query.school)) and.push({ rootAccountId: new mongoose.Types.ObjectId(String(query.school)) });
  const tag = text(query.tag, 30).toLowerCase();
  if (tag) and.push({ tags: tag });
  const q = text(query.q, 100).toLowerCase();
  if (/^#?\d{4,}$/.test(q)) and.push({ $or: [{ number: Number(q.replace('#', '')) }, { search: new RegExp(escapeRegex(q)) }] });
  // Every word must appear, in any order.
  else for (const word of q.split(/\s+/).filter(Boolean).slice(0, 8)) and.push({ search: new RegExp(escapeRegex(word)) });
  const sort = Object.hasOwn(SORTS, String(query.sort)) ? String(query.sort) : ['open', 'escalated', 'late', 'unassigned'].includes(view) ? 'due' : 'active';
  return { base, views, view, filter: { $and: and }, sort };
}

const deskRow = (r) => ({
  ...summary(r),
  priority: r.priority,
  tags: r.tags || [],
  dueAt: r.dueAt,
  solvedAt: r.solvedAt,
  from: r.requester ? fullName(r.requester) : r.guest?.name || 'Removed account',
  role: r.requester ? roleLabel(r.requester.role) : r.guest?.email ? 'Not signed in' : '',
  assignee: r.assignee ? fullName(r.assignee) : null,
  school: r.rootAccountId?.name || null,
  // Only while it is with MySl8te. A school that got one back has no use for this.
  escalatedBy: r.level === 'platform' && r.escalatedAt ? r.escalatedBy || 'school' : null,
});

const findRows = (filter, sort) =>
  SupportRequest.find(filter)
    .select('-messages -history -search')
    .sort(SORTS[sort])
    .populate('requester', 'firstName lastName role')
    .populate('assignee', 'firstName lastName')
    .populate('rootAccountId', 'name')
    .lean();

async function listDesk(user, query = {}) {
  const { base, views, view, filter, sort } = deskQuery(user, query);
  const page = pageOf(query);
  const names = Object.keys(views).filter((n) => !UNCOUNTED.has(n));
  const [rows, total, ...counts] = await Promise.all([
    findRows(filter, sort).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE),
    SupportRequest.countDocuments(filter),
    ...names.map((n) => SupportRequest.countDocuments({ $and: [base, views[n]] })),
  ]);
  return {
    view,
    sort,
    page,
    pages: pagesOf(total),
    total,
    counts: Object.fromEntries(names.map((n, i) => [n, counts[i]])),
    requests: rows.map(deskRow),
  };
}

/** How many requests this person's desk still has to answer, for the number in the menu. */
async function deskWaiting(user) {
  const { open: waiting } = viewFilters(user);
  return { open: await SupportRequest.countDocuments({ $and: [deskFilter(user), waiting] }) };
}

/** The choices for the desk's filters. */
async function deskChoices(user) {
  const base = deskFilter(user);
  const [staff, tags, schools] = await Promise.all([
    staffAt(isPlatform(user) ? null : user.rootAccountId),
    SupportRequest.aggregate([
      { $match: { ...base, 'tags.0': { $exists: true } } },
      { $unwind: '$tags' },
      { $group: { _id: '$tags', n: { $sum: 1 } } },
      { $sort: { n: -1, _id: 1 } },
      { $limit: 100 },
    ]),
    isPlatform(user) ? SupportRequest.distinct('rootAccountId', base) : [],
  ]);
  const accounts = schools.length ? await Account.find({ _id: { $in: schools } }).select('name').sort({ name: 1 }).limit(500).lean() : [];
  return {
    staff: staff.map((s) => ({ id: String(s._id), name: fullName(s) })),
    tags: tags.map((t) => t._id),
    schools: accounts.map((a) => ({ id: String(a._id), name: a.name })),
  };
}

async function listStaff(request) {
  const rows = await staffAt(deskOf(request), { adminsOnly: request.requesterRole === 'admin' });
  return rows.map((u) => ({ id: String(u._id), name: fullName(u) }));
}

async function getStaff(user, id) {
  const { request, viewer } = await load(user, id);
  staffOnly(viewer);
  return listStaff(request);
}

const SETTINGS_FIELDS = ['contactName', 'email', 'phone', 'hours', 'note'];

/** The school's contact details, and where a new request from this person would go. */
async function getSettings(user) {
  const [row, account, level] = await Promise.all([
    user.rootAccountId ? SupportSettings.findOne({ rootAccountId: user.rootAccountId }).lean() : null,
    user.rootAccountId ? Account.findById(user.rootAccountId).select('name').lean() : null,
    firstLevel(user.rootAccountId, permissionRole(user) === 'admin' ? 'admin' : user.role, user._id),
  ]);
  return {
    schoolName: account?.name || '',
    goesTo: level,
    canAnswer: isPlatform(user) || isDesk(user),
    ...Object.fromEntries(SETTINGS_FIELDS.map((f) => [f, row?.[f] || ''])),
    links: row?.links || [],
  };
}

async function putSettings(user, body = {}) {
  if (permissionRole(user) !== 'admin' || !user.rootAccountId) throw fail(403, 'Only a school admin can change these details.');
  const limits = { contactName: 120, email: 254, phone: 40, hours: 160, note: 600 };
  const set = { updatedBy: user._id };
  for (const field of SETTINGS_FIELDS) set[field] = text(body[field], limits[field]);
  if (set.email && !EMAIL.test(set.email)) throw fail(400, 'Enter a valid email address.');
  const links = Array.isArray(body.links) ? body.links.slice(0, 6) : [];
  set.links = links
    .map((l) => ({ label: text(l?.label, 80), url: text(l?.url, 500) }))
    .filter((l) => l.label || l.url);
  for (const link of set.links) {
    if (!link.label) throw fail(400, 'Give every link a name.');
    if (!/^https?:\/\/[^\s]+$/i.test(link.url)) throw fail(400, `The address for "${link.label}" must start with https:// or http://.`);
  }
  await SupportSettings.findOneAndUpdate({ rootAccountId: user.rootAccountId }, { $set: set }, { upsert: true });
  return getSettings(user);
}

const noticeOut = (n) => ({
  id: String(n._id),
  title: n.title,
  message: n.message,
  state: n.state,
  startsAt: n.startsAt,
  updatedAt: n.updatedAt,
  resolvedAt: n.resolvedAt,
});

async function getStatus() {
  const checkedAt = new Date();
  let database = false;
  try {
    await mongoose.connection.db.admin().command({ ping: 1 });
    database = true;
  } catch {
    /* reported below as not working */
  }
  if (!database) return { checkedAt, services: { app: true, database: false }, current: [], past: [] };
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const [current, past] = await Promise.all([
    SupportNotice.find({ state: { $ne: 'resolved' } }).sort({ startsAt: -1 }).limit(20).lean(),
    SupportNotice.find({ state: 'resolved', resolvedAt: { $gte: since } }).sort({ resolvedAt: -1 }).limit(30).lean(),
  ]);
  return { checkedAt, services: { app: true, database: true }, current: current.map(noticeOut), past: past.map(noticeOut) };
}

async function saveNotice(user, id, body = {}) {
  const title = needText(body.title, 140, 'Give the notice a title.');
  const message = needText(body.message, 1500, 'Say what is happening.');
  if (!SupportNotice.NOTICE_STATES.includes(body.state)) throw fail(400, 'Choose a state from the list.');
  const startsAt = body.startsAt ? new Date(body.startsAt) : new Date();
  if (Number.isNaN(startsAt.getTime())) throw fail(400, 'Enter a valid start time.');
  let notice;
  if (id) {
    notice = mongoose.isValidObjectId(id) ? await SupportNotice.findById(id) : null;
    if (!notice) throw fail(404, 'We could not find that notice.');
  } else {
    notice = new SupportNotice({ createdBy: user._id });
  }
  const wasResolved = notice.state === 'resolved';
  Object.assign(notice, { title, message, state: body.state });
  if (!id || body.startsAt) notice.startsAt = startsAt;
  if (body.state !== 'resolved') notice.resolvedAt = null;
  else if (!wasResolved) notice.resolvedAt = new Date();
  await notice.save();
  return noticeOut(notice);
}

async function removeNotice(id) {
  const gone = mongoose.isValidObjectId(id) ? await SupportNotice.findByIdAndDelete(id) : null;
  if (!gone) throw fail(404, 'We could not find that notice.');
  return { removed: true };
}

async function addFeedback(slug, body = {}) {
  if (!/^[a-z0-9-]{3,100}$/.test(String(slug))) throw fail(400, 'Unknown guide.');
  if (typeof body.helpful !== 'boolean') throw fail(400, 'Choose yes or no.');
  if (!/^[A-Za-z0-9-]{16,80}$/.test(String(body.voter || ''))) throw fail(400, 'Could not save your answer.');
  const set = { helpful: body.helpful };
  if (typeof body.comment === 'string') set.comment = text(body.comment, 1000);
  await HelpFeedback.updateOne({ slug, voter: body.voter }, { $set: set }, { upsert: true });
  return { saved: true };
}

async function feedbackReport() {
  const [totals, comments] = await Promise.all([
    HelpFeedback.aggregate([
      { $group: { _id: '$slug', yes: { $sum: { $cond: ['$helpful', 1, 0] } }, no: { $sum: { $cond: ['$helpful', 0, 1] } } } },
      { $sort: { no: -1, yes: -1, _id: 1 } },
      { $limit: 200 },
    ]),
    HelpFeedback.find({ comment: { $ne: '' } }).sort({ updatedAt: -1 }).limit(50).lean(),
  ]);
  return {
    totals: totals.map((t) => ({ slug: t._id, yes: t.yes, no: t.no })),
    comments: comments.map((c) => ({ id: String(c._id), slug: c.slug, helpful: c.helpful, comment: c.comment, at: c.updatedAt })),
  };
}

module.exports = {
  createRequest,
  createGuestRequest,
  getGuestRequest,
  guestReply,
  listMine,
  getRequest,
  reply,
  updateRequest,
  rateRequest,
  rateGuest,
  moveRequest,
  getFile,
  passOnLate,
  listDesk,
  deskWaiting,
  deskChoices,
  deskQuery,
  deskRow,
  findRows,
  open,
  serialize,
  setStatus,
  record,
  save,
  addMessage,
  notMerged,
  readForm,
  getStaff,
  getSettings,
  putSettings,
  getStatus,
  saveNotice,
  removeNotice,
  addFeedback,
  feedbackReport,
};
