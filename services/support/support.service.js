const mongoose = require('mongoose');
const SupportRequest = require('../../models/support/supportRequest.model');
const SupportCounter = require('../../models/support/supportCounter.model');
const SupportSettings = require('../../models/support/supportSettings.model');
const SupportNotice = require('../../models/support/supportNotice.model');
const HelpFeedback = require('../../models/support/helpFeedback.model');
const Account = require('../../models/account.model');
const FileAsset = require('../../models/fileAsset.model');
const User = require('../../models/user.model');
const { permissionRole, roleLabel } = require('../../utils/roles');
const notify = require('./supportNotify.service');

const { TOPICS, STATUSES, IMPACTS, MAX_MESSAGES } = SupportRequest;
const DESK_ROLES = new Set(['admin', 'registrar']);
const PAGE_SIZE = 25;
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

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function needText(value, max, message) {
  if (typeof value !== 'string' || !value.trim()) throw fail(400, message);
  if (value.trim().length > max) throw fail(400, `That is too long. The limit is ${max} characters.`);
  return value.trim();
}

const escapeRegex = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const same = (a, b) => Boolean(a && b) && String(a) === String(b);
const isPlatform = (user) => permissionRole(user) === 'platform_admin';
const isDesk = (user) => DESK_ROLES.has(permissionRole(user)) && Boolean(user.rootAccountId);
const fullName = (user) => [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();

/** What a school's desk may see. Requests from its admins stay with its admins. */
function schoolFilter(user) {
  const filter = { rootAccountId: user.rootAccountId };
  if (permissionRole(user) !== 'admin') filter.requesterRole = { $ne: 'admin' };
  return filter;
}

/**
 * How this person may act on a request: as staff, as the person who asked, or not at all (null).
 * Staff who raised the request themselves act as the person who asked.
 */
function viewerOf(user, request) {
  if (same(request.requester, user._id)) return 'requester';
  if (isPlatform(user)) return request.level === 'platform' ? 'platform' : null;
  if (!isDesk(user) || !same(request.rootAccountId, user.rootAccountId)) return null;
  if (request.requesterRole === 'admin' && permissionRole(user) !== 'admin') return null;
  return 'school';
}

async function load(user, id) {
  const request = mongoose.isValidObjectId(id) ? await SupportRequest.findById(id) : null;
  const viewer = request && viewerOf(user, request);
  // The same answer for "not yours" and "not there", so ids cannot be probed.
  if (!viewer) throw fail(404, 'We could not find that request.');
  return { request, viewer };
}

async function serialize(request, viewer) {
  const doc = request.toObject ? request.toObject() : request;
  const staff = viewer === 'school' || viewer === 'platform';
  const messages = doc.messages.filter((m) => {
    if (!m.internal) return true;
    // MySl8te's own notes stay with MySl8te; a school's notes go along when it passes a request on.
    return viewer === 'platform' || (viewer === 'school' && m.from !== 'platform');
  });
  const fileIds = messages.flatMap((m) => m.files || []);
  const [files, account, requester, assignee] = await Promise.all([
    fileIds.length ? FileAsset.find({ _id: { $in: fileIds }, isDeleted: false }).select('originalName mimeType size').lean() : [],
    doc.rootAccountId ? Account.findById(doc.rootAccountId).select('name code').lean() : null,
    staff && doc.requester ? User.findById(doc.requester).select('firstName lastName email role').lean() : null,
    staff && doc.assignee ? User.findById(doc.assignee).select('firstName lastName').lean() : null,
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
    }),
  };
}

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
  const someone = await User.exists({
    _id: { $ne: askerId },
    rootAccountId,
    role: { $in: [...DESK_ROLES] },
    accountStatus: { $ne: 'suspended' },
    branchAccountId: null,
  });
  return someone ? 'school' : 'platform';
}

function readForm(body = {}) {
  if (!TOPICS.includes(body.topic)) throw fail(400, 'Choose what this is about.');
  return {
    topic: body.topic,
    impact: IMPACTS.includes(body.impact) ? body.impact : 'question',
    subject: needText(body.subject, 160, 'Write a short summary.'),
    message: needText(body.message, 5000, 'Tell us what happened.'),
    context: { page: text(body.page, 300), browser: text(body.browser, 300), screen: text(body.screen, 40) },
  };
}

async function createRequest(user, body, files = [], meta = {}) {
  const form = readForm(body);
  const role = permissionRole(user) === 'admin' ? 'admin' : user.role;
  const level = await firstLevel(user.rootAccountId, role, user._id);
  const fileIds = await storeFiles(user, files, meta);
  const request = await SupportRequest.create({
    number: await SupportCounter.next(),
    rootAccountId: user.rootAccountId || null,
    requester: user._id,
    requesterRole: role,
    topic: form.topic,
    impact: form.impact,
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
  if (!/^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/.test(email)) throw fail(400, 'Enter a valid email address.');
  let account = null;
  if (body.schoolCode) {
    account = await require('../tenancy/institutionDirectory.service').findRootAccountByCode(text(body.schoolCode, 60));
    if (!account) throw fail(400, 'We could not find that school. Search for it again.');
  }
  const request = await SupportRequest.create({
    number: await SupportCounter.next(),
    rootAccountId: account?._id || null,
    guest: { name, email },
    topic: form.topic,
    impact: form.impact,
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

async function listMine(user) {
  const rows = await SupportRequest.find({ requester: user._id }).select('-messages').sort({ lastActivityAt: -1 }).limit(100).lean();
  return rows.map(summary);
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

function setStatus(request, status) {
  request.status = status;
  request.solvedAt = status === 'solved' ? new Date() : null;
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

async function requesterReply(request, { user = null, body, solved, files = [], meta }) {
  if (solved === true || solved === 'true') {
    if (text(body, 5000)) addMessage(request, { author: user?._id, authorName: user ? fullName(user) : request.guest.name, from: 'requester', body: text(body, 5000) });
    setStatus(request, 'solved');
    request.lastActivityAt = new Date();
    await save(request);
    return serialize(request, 'requester');
  }
  const message = needText(body, 5000, 'Write a message first.');
  const fileIds = user ? await storeFiles(user, files, meta) : [];
  addMessage(request, { author: user?._id, authorName: user ? fullName(user) : request.guest.name, from: 'requester', body: message, files: fileIds });
  setStatus(request, 'open');
  await save(request);
  notify.inBackground(() => notify.tellDesk(request, { title: 'New reply on a help request', eventKey: lastKey(request), actorId: user?._id }));
  return serialize(request, 'requester');
}

async function guestReply(token, body = {}) {
  return requesterReply(await guestRequest(token), { body: body.body, solved: body.solved });
}

async function reply(user, id, body = {}, files = [], meta = {}) {
  const { request, viewer } = await load(user, id);
  if (viewer === 'requester') return requesterReply(request, { user, body: body.body, solved: body.solved, files, meta });

  const internal = body.internal === true || body.internal === 'true';
  const message = needText(body.body, 5000, 'Write a message first.');
  const status = body.status || (internal ? request.status : 'waiting');
  if (!STATUSES.includes(status)) throw fail(400, 'Choose a status from the list.');
  const fileIds = await storeFiles(user, files, meta);
  addMessage(request, { author: user._id, authorName: fullName(user), from: viewer, body: message, internal, files: fileIds });
  if (!internal && !request.assignee) request.assignee = user._id;
  if (status !== request.status) setStatus(request, status);
  await save(request);
  if (!internal) {
    const title = status === 'solved' ? 'Your help request was answered and marked solved' : 'You have a reply to your help request';
    notify.inBackground(() => notify.tellRequester(request, { title, eventKey: lastKey(request) }));
  }
  return serialize(request, viewer);
}

function staffOnly(viewer) {
  if (viewer === 'requester') throw fail(403, 'Only the people answering this request can do that.');
}

async function updateRequest(user, id, body = {}) {
  const { request, viewer } = await load(user, id);
  staffOnly(viewer);
  let solvedNow = false;
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) throw fail(400, 'Choose a status from the list.');
    solvedNow = body.status === 'solved' && request.status !== 'solved';
    setStatus(request, body.status);
  }
  if (body.topic !== undefined) {
    if (!TOPICS.includes(body.topic)) throw fail(400, 'Choose a topic from the list.');
    request.topic = body.topic;
  }
  if (body.assigneeId !== undefined) {
    if (!body.assigneeId) request.assignee = null;
    else {
      const allowed = await listStaff(user, request);
      if (!allowed.some((s) => s.id === String(body.assigneeId))) throw fail(400, 'That person cannot answer this request.');
      request.assignee = body.assigneeId;
    }
  }
  await save(request);
  if (solvedNow) {
    notify.inBackground(() => notify.tellRequester(request, { title: 'Your help request was marked solved', eventKey: `solved:${request._id}:${request.solvedAt.getTime()}` }));
  }
  return serialize(request, viewer);
}

/** Passes a request between the school's desk and MySl8te. The note stays between the two desks. */
async function moveRequest(user, id, to, body = {}) {
  const { request, viewer } = await load(user, id);
  staffOnly(viewer);
  if ((to === 'platform') !== (viewer === 'school') || request.level === to) throw fail(400, 'This request is already there.');
  if (to === 'school' && !request.rootAccountId) throw fail(400, 'This request is not from a school, so it cannot be sent to one.');
  const note = needText(body.note, 5000, to === 'platform' ? 'Tell MySl8te what you have tried.' : 'Tell the school what to do next.');
  // A note to the school must be readable by the school, so it is not marked as MySl8te's own.
  addMessage(request, { author: user._id, authorName: `${fullName(user)}${viewer === 'platform' ? ' (MySl8te)' : ''}`, from: 'school', body: note, internal: true });
  addMessage(request, { from: 'system', body: to === 'platform' ? 'Sent to MySl8te' : 'Sent back to the school' });
  request.level = to;
  request.assignee = null;
  if (to === 'platform') request.escalatedAt = new Date();
  setStatus(request, 'open');
  await save(request);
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

function deskFilter(user) {
  if (isPlatform(user)) return { level: 'platform' };
  if (isDesk(user)) return schoolFilter(user);
  throw fail(403, 'Only school admins and office staff can open the help desk.');
}

const viewFilters = (user) => {
  const atDesk = isPlatform(user) ? {} : { level: 'school' };
  return {
    open: { ...atDesk, status: 'open' },
    mine: { assignee: user._id, status: { $ne: 'solved' } },
    waiting: { ...atDesk, status: 'waiting' },
    ...(isPlatform(user) ? {} : { platform: { level: 'platform', status: { $ne: 'solved' } } }),
    solved: { status: 'solved' },
  };
};

async function listDesk(user, query = {}) {
  const base = deskFilter(user);
  const views = viewFilters(user);
  const view = Object.hasOwn(views, String(query.view)) ? String(query.view) : 'open';
  const and = [base, views[view]];
  if (TOPICS.includes(query.topic)) and.push({ topic: query.topic });
  const q = text(query.q, 100);
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const people = await User.find({
      ...(isPlatform(user) ? {} : { rootAccountId: user.rootAccountId }),
      $or: [{ firstName: rx }, { lastName: rx }, { email: rx }],
    }).select('_id').limit(200).lean();
    const or = [{ subject: rx }, { 'guest.name': rx }, { 'guest.email': rx }, { requester: { $in: people.map((p) => p._id) } }];
    if (/^\d+$/.test(q)) or.push({ number: Number(q) });
    and.push({ $or: or });
  }
  const page = Math.max(1, Math.min(1000, parseInt(query.page, 10) || 1));
  const filter = { $and: and };
  const names = Object.keys(views);
  const [rows, total, ...counts] = await Promise.all([
    SupportRequest.find(filter)
      .select('-messages')
      // Oldest first where someone is waiting on the desk, newest first elsewhere.
      .sort({ lastActivityAt: view === 'open' ? 1 : -1, _id: 1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate('requester', 'firstName lastName role')
      .populate('assignee', 'firstName lastName')
      .populate('rootAccountId', 'name')
      .lean(),
    SupportRequest.countDocuments(filter),
    ...names.map((n) => SupportRequest.countDocuments({ $and: [base, views[n]] })),
  ]);
  return {
    view,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    total,
    counts: Object.fromEntries(names.map((n, i) => [n, counts[i]])),
    requests: rows.map((r) => ({
      ...summary(r),
      from: r.requester ? fullName(r.requester) : r.guest?.name || 'Removed account',
      role: r.requester ? roleLabel(r.requester.role) : 'Not signed in',
      assignee: r.assignee ? fullName(r.assignee) : null,
      school: r.rootAccountId?.name || null,
    })),
  };
}

async function listStaff(user, request = null) {
  const filter = isPlatform(user)
    ? { role: 'platform_admin' }
    : {
        rootAccountId: user.rootAccountId,
        role: { $in: request?.requesterRole === 'admin' ? ['admin'] : [...DESK_ROLES] },
        branchAccountId: null,
      };
  const rows = await User.find({ ...filter, accountStatus: { $ne: 'suspended' } }).select('firstName lastName').sort({ firstName: 1 }).limit(100).lean();
  return rows.map((u) => ({ id: String(u._id), name: fullName(u) }));
}

async function getStaff(user, id) {
  const { request, viewer } = await load(user, id);
  staffOnly(viewer);
  return listStaff(user, request);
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
  if (set.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(set.email)) throw fail(400, 'Enter a valid email address.');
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
  moveRequest,
  getFile,
  listDesk,
  getStaff,
  getSettings,
  putSettings,
  getStatus,
  saveNotice,
  removeNotice,
  addFeedback,
  feedbackReport,
};
