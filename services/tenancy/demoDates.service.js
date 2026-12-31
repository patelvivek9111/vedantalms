'use strict';

const mongoose = require('mongoose');
const { fail } = require('./provisionAccount.service');

/**
 * Gives the work in a demo school's course the days it is meant to have.
 *
 * A demo is loaded in one go, so the app stamps a whole year of homework with one afternoon. This moves
 * those dates, and nothing else, in a school that was created as a demo. `isDemo` can only be set when a
 * school is created, so no real school can ever be changed here. Every write is also limited to the school
 * and to the course named in the request.
 */

const MINUTE = 60e3;
const INDIA = 330;
const MAX_ITEMS = 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KINDS = ['work', 'submissions', 'discussions', 'announcements', 'polls', 'games'];

const isMap = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const oid = (value) => {
  if (!/^[a-f0-9]{24}$/i.test(String(value))) throw fail(400, 'That is not a valid id.');
  return new mongoose.Types.ObjectId(String(value));
};
const after = (date, minutes) => new Date(date.getTime() + minutes * MINUTE);

const bothAt = (at) => ({ createdAt: at, updatedAt: at });
/** Never later than a few minutes ago. */
const earlier = (date) => new Date(Math.min(date.getTime(), Date.now() - 10 * MINUTE));

/** A day that has already happened. Only the end of a poll may still be ahead. */
function day(value, { ahead = false } = {}) {
  const d = new Date(typeof value === 'string' ? value : NaN);
  if (Number.isNaN(d.getTime())) throw fail(400, 'Every date must be a date and time.');
  if (!ahead && d.getTime() > Date.now()) throw fail(400, 'Work in a demo cannot be dated in the future.');
  return d;
}

/** Phones put the day in the name of a scan, so "Scan 31 Dec 1.pdf" has to follow the new date. */
function scanName(name, date) {
  const local = after(date, INDIA);
  return String(name).replace(/^Scan \d+ [A-Z][a-z]{2} /, `Scan ${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]} `);
}
const plain = (html) => String(html ?? '').replace(/<[^>]*>|&[#\w]+;|[^\w]/g, '');

async function setDemoDates(account, courseId, body = {}) {
  if (!account.isDemo) throw fail(403, 'Dates can only be changed in a school that was created as a demo.');
  for (const kind of KINDS) {
    if (body[kind] === undefined) continue;
    if (!isMap(body[kind])) throw fail(400, `${kind} must be a list of dates by id.`);
    if (Object.keys(body[kind]).length > MAX_ITEMS) throw fail(400, `Send at most ${MAX_ITEMS} ${kind} at a time.`);
  }

  const { db } = mongoose.connection;
  const school = account._id;
  const course = await db.collection('courses').findOne({ _id: oid(courseId), rootAccountId: school });
  if (!course) throw fail(404, 'We could not find that course in this school.');

  const people = (
    await db.collection('users').find({ _id: { $in: [...(course.students || []), course.instructor].filter(Boolean) }, rootAccountId: school }).project({ _id: 1 }).toArray()
  ).map((u) => u._id);
  const changed = {};
  const skipped = [];
  const set = async (name, filter, $set) => {
    if (!Object.keys($set).length) return 0;
    const r = await db.collection(name).updateMany(filter, { $set });
    changed[name] = (changed[name] || 0) + r.matchedCount;
    return r.matchedCount;
  };
  const notices = ({ user, ...filter }, at) => set('notifications', { ...filter, user: { $in: user ? people.filter((id) => id.equals(user)) : people } }, bothAt(at));

  // Work belongs to the course through its module, and team work through its set of teams.
  const idsOf = async (name) => (await db.collection(name).find({ course: course._id }).project({ _id: 1 }).toArray()).map((x) => x._id);
  const ours = { rootAccountId: school, $or: [{ module: { $in: await idsOf('modules') } }, { groupSet: { $in: await idsOf('groupsets') } }] };

  for (const [id, w] of Object.entries(body.work || {})) {
    const at = day(w?.at);
    if (!(await set(w.page ? 'pages' : 'assignments', { _id: oid(id), ...ours }, bothAt(at)))) skipped.push(id);
  }

  for (const [id, w] of Object.entries(body.submissions || {})) {
    const at = day(w?.at);
    const marked = w.marked ? day(w.marked) : null;
    const s = await db.collection('submissions').findOne({ _id: oid(id), rootAccountId: school });
    if (!s || !(await db.collection('assignments').findOne({ _id: s.assignment, ...ours }))) {
      skipped.push(id);
      continue;
    }
    await moveSubmission({ db, school, course, set, notices }, s, { at, marked, minutes: Number(w.minutes) || 0, limit: Number(w.limit) || 0 });
  }

  for (const [id, w] of Object.entries(body.discussions || {})) {
    const at = day(w?.at);
    const thread = await db.collection('threads').findOne({ _id: oid(id), course: course._id });
    if (!thread) {
      skipped.push(id);
      continue;
    }
    await moveDiscussion({ db, school, set, notices, skipped }, thread, { at, marked: w.marked ? day(w.marked) : null, posts: Array.isArray(w.posts) ? w.posts : [] });
  }

  for (const [id, w] of Object.entries(body.announcements || {})) {
    const at = day(w?.at);
    const a = await db.collection('announcements').findOne({ _id: oid(id), course: course._id, rootAccountId: school });
    if (!a) {
      skipped.push(id);
      continue;
    }
    const dates = { createdAt: at };
    (a.comments || []).forEach((c, i) => {
      const found = (w.comments || []).find((x) => x.text === c.text);
      if (found) dates[`comments.${i}.createdAt`] = day(found.at);
    });
    await set('announcements', { _id: a._id }, dates);
    await notices({ relatedId: a._id }, at);
  }

  for (const [id, w] of Object.entries(body.polls || {})) {
    const at = day(w?.at);
    const p = await db.collection('polls').findOne({ _id: oid(id), course: course._id, rootAccountId: school });
    if (!p) {
      skipped.push(id);
      continue;
    }
    const dates = { ...bothAt(at), endDate: day(w.end, { ahead: true }) };
    (p.studentVotes || []).forEach((v, i) => {
      const voted = w.votes?.[String(v.student)];
      if (voted) dates[`studentVotes.${i}.votedAt`] = day(voted);
    });
    await set('polls', { _id: p._id }, dates);
  }

  for (const [id, w] of Object.entries(body.games || {})) {
    const at = day(w?.at);
    const g = await db.collection('quizsessions').findOne({ _id: oid(id), course: course._id });
    if (!g) {
      skipped.push(id);
      continue;
    }
    const dates = { createdAt: at, startedAt: after(at, 2), endedAt: after(at, 5) };
    (g.participants || []).forEach((p, i) => {
      dates[`participants.${i}.joinedAt`] = after(at, 1);
      (p.answers || []).forEach((_, j) => {
        dates[`participants.${i}.answers.${j}.answeredAt`] = after(at, 2.3 + j * 0.5);
      });
    });
    await set('quizsessions', { _id: g._id }, dates);
  }

  // Nobody leaves months of notices unread.
  const old = new Date(Date.now() - 2 * 24 * 60 * MINUTE);
  await set('notifications', { user: { $in: people }, createdAt: { $lt: old }, read: false }, { read: true, readAt: old });
  return { changed, skipped };
}

async function moveSubmission({ db, school, course, set, notices }, s, { at, marked, minutes, limit }) {
  const dates = { submittedAt: at, createdAt: at, updatedAt: marked || at };
  if (marked) {
    for (const f of ['gradedAt', 'gradesReleasedAt', 'feedbackReleasedAt']) if (s[f]) dates[f] = marked;
    if (s.rubricAssessment?.assessedAt) dates['rubricAssessment.assessedAt'] = marked.toISOString();
  }
  if (s.autoGradeExecutedAt) dates.autoGradeExecutedAt = at;
  if (minutes && s.attemptStartedAt) {
    dates.attemptStartedAt = after(at, -minutes);
    dates.attemptDeadlineAt = after(at, limit - minutes);
    if (s.lastHeartbeatAt) dates.lastHeartbeatAt = at;
  }
  (s.files || []).forEach((f, i) => {
    for (const key of ['name', 'originalName', 'originalname']) {
      if (typeof f?.[key] === 'string' && scanName(f[key], at) !== f[key]) dates[`files.${i}.${key}`] = scanName(f[key], at);
    }
  });
  await set('submissions', { _id: s._id }, dates);

  const files = await db.collection('fileassets').find({ _id: { $in: s.fileAssets || [] }, rootAccountId: school }).toArray();
  for (const f of files) {
    await set('fileassets', { _id: f._id }, { ...bothAt(after(at, -2)), ...(f.originalName && { originalName: scanName(f.originalName, at) }) });
  }
  if (marked && s.teacherFeedbackFileAssets?.length) {
    await set('fileassets', { _id: { $in: s.teacherFeedbackFileAssets.map(oid) }, rootAccountId: school }, bothAt(marked));
  }

  const notes = { submission: s._id, rootAccountId: school };
  await set('documentannotations', { ...notes, createdBy: { $ne: s.student } }, bothAt(marked || at));
  await set('documentannotations', { ...notes, createdBy: s.student }, bothAt(after(at, -4)));
  if (marked) {
    await set('documentannotations', { ...notes, 'comments.0': { $exists: true } }, { 'comments.0.createdAt': earlier(after(marked, 140)) });
    await set('gradebookcellhistories', { course: course._id, assignment: s.assignment, student: s.student }, bothAt(marked));
    const reviews = await db.collection('peerreviewallocations').find({ submission: s._id, rootAccountId: school }).toArray();
    for (const r of reviews) {
      // About a day later, and not everyone at once.
      const done = earlier(after(marked, 1500 + (String(r._id).charCodeAt(23) % 40) * 37));
      const x = { createdAt: marked, updatedAt: done };
      if (r.assignedAt) x.assignedAt = marked;
      if (r.completedAt) x.completedAt = done;
      (r.comments || []).forEach((_, i) => {
        x[`comments.${i}.createdAt`] = done;
      });
      await set('peerreviewallocations', { _id: r._id }, x);
    }
  }
  await set('submissionversions', { submission: s._id }, { submittedAt: at, createdAt: at });
  await notices({ relatedId: s._id }, at);
  if (marked) await notices({ relatedId: s.assignment, user: s.student, type: { $in: ['grade', 'assignment_graded'] } }, marked);
}

async function moveDiscussion({ db, school, set, notices, skipped }, thread, { at, marked, posts }) {
  const list = posts.map((p) => ({ by: String(p.by), text: plain(p.text), at: day(p.at) }));
  const times = list.map((p) => p.at.getTime());
  const last = times.length ? new Date(Math.max(...times)) : at;
  const dates = { createdAt: at, updatedAt: last, lastActivity: last };
  if (marked) {
    (thread.studentGrades || []).forEach((g, i) => {
      if (g.gradedAt) dates[`studentGrades.${i}.gradedAt`] = marked;
    });
    if (thread.gradesReleasedAt) dates.gradesReleasedAt = marked;
  }
  await set('threads', { _id: thread._id }, dates);

  const replies = await db.collection('discussionreplies').find({ threadId: thread._id, rootAccountId: school }).toArray();
  const used = new Set();
  for (const p of list) {
    const r = replies.find((x) => !used.has(x) && String(x.authorId) === p.by && plain(x.content) === p.text);
    if (!r) {
      skipped.push(`${thread._id} post`);
      continue;
    }
    used.add(r);
    const x = bothAt(p.at);
    (r.likes || []).forEach((l, i) => {
      if (l?.likedAt) x[`likes.${i}.likedAt`] = earlier(after(p.at, 30 + i * 47));
    });
    await set('discussionreplies', { _id: r._id }, x);
  }
  for (const p of await db.collection('discussionparticipations').find({ threadId: thread._id }).toArray()) {
    const mine = list.filter((x) => x.by === String(p.userId)).map((x) => x.at.getTime());
    if (mine.length) await set('discussionparticipations', { _id: p._id }, { firstReplyAt: new Date(Math.min(...mine)), lastReplyAt: new Date(Math.max(...mine)) });
  }
  await notices({ relatedId: thread._id }, at);
}

module.exports = { setDemoDates };
