// The help desk: reply times, assignment, saved replies, bulk changes, joining, reports and the sweep.
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/contactFormMail', () => ({
  ...jest.requireActual('../../../utils/contactFormMail'),
  sendPlatformMail: jest.fn().mockResolvedValue({ success: true }),
}));
const { sendPlatformMail } = require('../../../utils/contactFormMail');

const PW = 'Password1!';
const DOMAIN = '@desk.example.com';

let app;
let User;
let Account;
let SupportRequest;
let Notification;
let models;
let schoolA;
let schoolB;
const u = {};

const as = (who) => {
  const wrap = (m) => (p) =>
    request(app)[m](`/api/support${p}`).set('X-Account-Code', who.code).set('Authorization', `Bearer ${who.token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') };
};
const open = () => request(app);

async function makeUser(name, role, school) {
  const email = `${name}${DOMAIN}`;
  const user = await User.create({ firstName: name, lastName: 'T', email, password: PW, role, rootAccountId: school._id, accountId: school._id });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: school._id, role });
  const res = await request(app).post('/api/auth/login').set('X-Account-Code', school.code).send({ email, password: PW });
  expect(res.body.token).toBeTruthy();
  return { user, token: res.body.token, code: school.code };
}

const form = (extra = {}) => ({ topic: 'grades', subject: 'My mark is missing', message: 'I handed it in on Monday.', ...extra });
const ask = async (who, extra) => {
  const res = await as(who).post('/requests').send(form(extra));
  expect(res.status).toBe(201);
  return res.body.data;
};
/** Notices go out after the response, so one test's can still be on their way when the next starts. */
const notices = new Set();
const trackNotices = () => {
  const notify = require('../../../services/support/supportNotify.service');
  const send = notify.inBackground;
  notify.inBackground = (work) =>
    send(() => {
      const sent = Promise.resolve().then(work);
      notices.add(sent);
      return sent.finally(() => notices.delete(sent));
    });
};
const noticesSent = async () => {
  await new Promise((r) => setImmediate(r));
  while (notices.size) await Promise.allSettled([...notices]);
};
const settle = async (check) => {
  for (let i = 0; i < 40; i += 1) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Timed out waiting for a notice');
};

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  trackNotices();
  User = require('../../../models/user.model');
  Account = require('../../../models/account.model');
  Notification = require('../../../models/notification.model');
  SupportRequest = require('../../../models/support/supportRequest.model');
  models = [
    SupportRequest,
    require('../../../models/support/supportSettings.model'),
    require('../../../models/support/supportNotice.model'),
    require('../../../models/support/helpFeedback.model'),
    require('../../../models/support/supportCounter.model'),
    require('../../../models/support/supportDeskConfig.model'),
    require('../../../models/support/supportSavedReply.model'),
    require('../../../models/support/supportPresence.model'),
  ];
  await Promise.all(models.map((m) => m.init()));
  clearTenantCache();
  await User.deleteMany({ email: /@desk\.example\.com$/ });
  schoolA = await ensureDefaultRootAccount();
  await Account.deleteMany({ code: 'DESKB' });
  schoolB = await Account.create({ name: 'Support College B', code: 'DESKB', parentAccountId: null, institutionMode: 'college' });
  const people = [
    ['student', 'student', schoolA],
    ['classmate', 'student', schoolA],
    ['parent', 'parent', schoolA],
    ['accountant', 'accountant', schoolA],
    ['teacher', 'teacher', schoolA],
    ['office', 'registrar', schoolA],
    ['admin', 'admin', schoolA],
    ['adminb', 'admin', schoolB],
    ['platform', 'platform_admin', schoolA],
  ];
  for (const [name, role, school] of people) u[name] = await makeUser(name, role, school);
});

beforeEach(async () => {
  await noticesSent();
  sendPlatformMail.mockClear();
  await Promise.all([...models.map((m) => m.deleteMany({})), Notification.deleteMany({})]);
});


const sweeper = () => require('../../../services/support/supportSweep.service');
const sweep = (now) => sweeper().sweep(now);
const announceReports = (now) => sweeper().announceReports(now);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const CONFIG = {
  timezone: 'UTC', allDay: true, days: [0, 1, 2, 3, 4, 5, 6].map(() => ({ open: true, from: '09:00', to: '17:00' })), holidays: [],
  targets: { urgent: 60, high: 120, normal: 480, low: 960 }, showTarget: true, lateReminders: true, shareEvenly: false, topicOwners: [], autoSolveDays: 7, alertEmail: '',
};
const setUp = async (change = {}, who = u.admin) => {
  const res = await as(who).put('/desk/config').send({ ...CONFIG, ...change });
  expect(res.body.message).toBeUndefined();
  return res.body.data;
};
const get = async (who, id) => (await as(who).get(`/requests/${id}`)).body.data;
const reply = async (who, id, body) => (await as(who).post(`/requests/${id}/messages`).send(body)).body.data;
const patch = (who, id, body) => as(who).patch(`/requests/${id}`).send(body);
const idOf = (who) => String(who.user._id);

describe('desk settings', () => {
  it('starts with working defaults, and only a school admin can change them', async () => {
    const res = await as(u.office).get('/desk/config');
    expect(res.body.data).toMatchObject({ saved: false, canEdit: false, autoSolveDays: 14, targets: { normal: 480 } });
    expect((await as(u.office).put('/desk/config').send(CONFIG)).status).toBe(403);
    expect((await as(u.teacher).get('/desk/config')).status).toBe(403);
    expect((await setUp()).canEdit).toBe(true);
  });

  it('keeps each desk apart', async () => {
    await setUp({ autoSolveDays: 3 });
    expect((await as(u.adminb).get('/desk/config')).body.data.autoSolveDays).toBe(14);
    expect((await as(u.platform).get('/desk/config')).body.data.autoSolveDays).toBe(14);
  });

  it.each([
    ['time zone', { timezone: 'Mars/Base' }],
    ['hours', { allDay: false, days: CONFIG.days.map((d) => ({ ...d, from: '18:00' })) }],
    ['no open day', { allDay: false, days: CONFIG.days.map((d) => ({ ...d, open: false })) }],
    ['holiday', { holidays: ['2026-02-31'] }],
    ['reply time', { targets: { ...CONFIG.targets, low: 1 } }],
    ['days', { autoSolveDays: 400 }],
    ['email', { alertEmail: 'nope' }],
  ])('refuses a wrong %s', async (_, change) => {
    expect((await as(u.admin).put('/desk/config').send({ ...CONFIG, ...change })).status).toBe(400);
  });

  it('emails the shared inbox without quoting what was written', async () => {
    await setUp({ alertEmail: 'office@example.com' });
    await ask(u.student, { subject: 'Private words' });
    await settle(() => sendPlatformMail.mock.calls.some(([m]) => m.to === 'office@example.com'));
    expect(JSON.stringify(sendPlatformMail.mock.calls)).not.toContain('Private words');
  });
});

describe('reply times', () => {
  it('sets a priority from how much it affects the person, and a time to reply by', async () => {
    await setUp();
    const made = await ask(u.student, { impact: 'blocked' });
    expect(new Date(made.replyBy) - new Date(made.createdAt)).toBeGreaterThan(2 * HOUR - 5000);
    const seen = await get(u.office, made.id);
    expect(seen).toMatchObject({ priority: 'high' });
    expect(seen.dueAt).toBe(made.replyBy);
  });

  it('does not promise a time unless the desk chose to', async () => {
    await setUp({ showTarget: false });
    expect((await ask(u.student)).replyBy).toBeNull();
  });

  it('stops on a reply, and starts again from the first new message', async () => {
    await setUp();
    const made = await ask(u.student);
    expect((await reply(u.office, made.id, { body: 'Try again.' })).dueAt).toBeNull();
    await reply(u.student, made.id, { body: 'Still broken.' });
    const first = (await get(u.office, made.id)).dueAt;
    await reply(u.student, made.id, { body: 'Hello?' });
    expect((await get(u.office, made.id)).dueAt).toBe(first);
  });

  it('is not stopped by an internal note', async () => {
    const made = await ask(u.student);
    expect((await reply(u.office, made.id, { body: 'Checking.', internal: true })).dueAt).not.toBeNull();
  });

  it('moves with the priority', async () => {
    await setUp();
    const made = await ask(u.student);
    const row = (await patch(u.office, made.id, { priority: 'urgent' })).body.data;
    expect(new Date(row.dueAt) - new Date(made.createdAt)).toBeLessThan(HOUR + 5000);
    expect(row.history).toEqual([expect.objectContaining({ what: 'priority', to: 'urgent', byName: 'office T' })]);
  });

  it('reminds the desk once about a late reply', async () => {
    const made = await ask(u.student);
    await settle(async () => (await Notification.countDocuments({ user: u.office.user._id })) === 1);
    const { dueAt } = await SupportRequest.findById(made.id).lean();
    const late = new Date(dueAt.getTime() + 1000);
    expect((await sweep(late)).late).toBe(1);
    expect((await sweep(late)).late).toBe(0);
    await SupportRequest.updateOne({ _id: made.id }, { $set: { dueAt: new Date(Date.now() - HOUR) } });
    const list = (await as(u.office).get('/desk?view=late')).body.data;
    expect(list.requests.map((r) => r.id)).toEqual([made.id]);
    expect(list.counts.late).toBe(1);
  });
});

describe('who answers', () => {
  it('gives a topic to its owner', async () => {
    await setUp({ topicOwners: [{ topic: 'fees', userId: idOf(u.admin) }] });
    expect((await get(u.office, (await ask(u.student, { topic: 'fees' })).id)).assignee.name).toBe('admin T');
    expect((await get(u.office, (await ask(u.student)).id)).assignee).toBeNull();
  });

  it('shares requests evenly', async () => {
    await setUp({ shareEvenly: true });
    const names = [];
    for (let i = 0; i < 4; i += 1) names.push((await get(u.admin, (await ask(u.student)).id)).assignee.name);
    expect(names.filter((n) => n === 'admin T')).toHaveLength(2);
  });

  it('tells the person who is asked to take over, not the one who asked', async () => {
    const made = await ask(u.student);
    await settle(async () => (await Notification.countDocuments({ user: u.admin.user._id })) === 1);
    await patch(u.office, made.id, { assigneeId: idOf(u.admin) });
    await settle(async () => (await Notification.countDocuments({ user: u.admin.user._id })) === 2);
    expect(await Notification.countDocuments({ user: u.office.user._id })).toBe(1);
  });
});

describe('finding requests', () => {
  it('filters by priority, tag, person and words in any order', async () => {
    const a = await ask(u.student, { impact: 'many', subject: 'Report card is blank' });
    const b = await ask(u.classmate);
    await patch(u.office, a.id, { tags: ['Printer ', 'printer', 'Term 1'], assigneeId: idOf(u.office) });
    const find = async (q) => (await as(u.office).get(`/desk?${q}`)).body.data.requests.map((r) => r.id);
    expect(await find('priority=urgent')).toEqual([a.id]);
    expect(await find('tag=printer')).toEqual([a.id]);
    expect(await find('q=blank%20card')).toEqual([a.id]);
    expect(await find(`q=%23${b.number}`)).toEqual([b.id]);
    expect(await find('assignee=none')).toEqual([b.id]);
    expect(await find('sort=priority')).toEqual([a.id, b.id]);
    expect((await as(u.office).get('/desk/choices')).body.data.tags).toEqual(['printer', 'term 1']);
    expect((await as(u.adminb).get('/desk/choices')).body.data.tags).toEqual([]);
  });

  it('pages a person’s own requests and shows none of the staff fields', async () => {
    const made = await ask(u.student);
    await patch(u.office, made.id, { tags: ['tricky'] });
    const res = (await as(u.student).get('/requests?show=open&q=mark')).body.data;
    expect(res).toMatchObject({ total: 1, all: 1, pages: 1 });
    const seen = JSON.stringify([res, await get(u.student, made.id)]);
    for (const hidden of ['tricky', 'priority', 'history', 'assignee']) expect(seen).not.toContain(hidden);
  });

  it('exports what the filters show, without running formulas', async () => {
    await ask(u.student, { subject: '=1+1' });
    const res = await as(u.office).get('/desk/export?view=all');
    expect(res.headers['content-type']).toMatch('text/csv');
    expect(res.text).toContain(`"'=1+1"`);
    expect((await as(u.student).get('/desk/export')).status).toBe(403);
  });
});

describe('changing several at once', () => {
  it('changes the ones this desk can see and says which it could not', async () => {
    const a = await ask(u.student);
    const other = await ask(u.adminb);
    const res = await as(u.office).post('/desk/bulk').send({ ids: [a.id, other.id], change: { status: 'solved', addTag: 'done' } });
    expect(res.body.data).toMatchObject({ done: 1, failed: [{ id: other.id }] });
    expect(await get(u.office, a.id)).toMatchObject({ status: 'solved', tags: ['done'] });
    expect((await as(u.student).post('/desk/bulk').send({ ids: [a.id], change: { status: 'open' } })).status).toBe(403);
    expect((await as(u.office).post('/desk/bulk').send({ ids: [a.id], change: {} })).status).toBe(400);
  });
});

describe('joining requests', () => {
  it('moves the messages over and closes the first', async () => {
    const a = await ask(u.student, { message: 'First words' });
    const b = await ask(u.student, { message: 'Second words' });
    const res = await as(u.office).post(`/requests/${a.id}/merge`).send({ intoId: b.id });
    expect(res.body.data.messages.map((m) => m.body)).toEqual(expect.arrayContaining(['First words', 'Second words']));
    const closed = await get(u.student, a.id);
    expect(closed).toMatchObject({ status: 'solved', mergedInto: { id: b.id, number: b.number } });
    expect((await as(u.student).post(`/requests/${a.id}/messages`).send({ body: 'Hi' })).status).toBe(400);
  });

  it('refuses requests from different people, and the person who asked', async () => {
    const a = await ask(u.student);
    const b = await ask(u.classmate);
    expect((await as(u.office).post(`/requests/${a.id}/merge`).send({ intoId: b.id })).status).toBe(400);
    const c = await ask(u.student);
    expect((await as(u.student).post(`/requests/${a.id}/merge`).send({ intoId: c.id })).status).toBe(403);
  });

  it('does not give a signed-out person a way into the joined request', async () => {
    const guest = { ...form(), name: 'Asha', email: 'asha@example.com', schoolCode: schoolA.code };
    const send = async () => (await open().post('/api/support/guest').send(guest)).body.data;
    const [a, b] = [await send(), await send()];
    const ids = (await SupportRequest.find({}).sort({ number: 1 })).map((r) => String(r._id));
    expect((await as(u.office).post(`/requests/${ids[0]}/merge`).send({ intoId: ids[1] })).status).toBe(200);
    const seen = (await open().get('/api/support/guest').set('X-Support-Token', a.token)).body.data;
    expect(seen.mergedInto).toEqual({ number: b.number, id: null });
  });
});

describe('writing down a request for someone', () => {
  const make = (who, person, extra) => as(who).post('/desk/requests').send(form({ personId: idOf(person), ...extra }));

  it('opens it in their name, with the staff member answering', async () => {
    const res = await make(u.office, u.parent);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ viewer: 'school', loggedBy: 'office T', assignee: { name: 'office T' }, requester: { name: 'parent T' } });
    expect((await get(u.parent, res.body.data.id)).viewer).toBe('requester');
  });

  it('finds only people this desk may help', async () => {
    const names = async (who, q) => (await as(who).get(`/desk/people?q=${q}`)).body.data.map((p) => p.name);
    expect(await names(u.office, 'stud')).toEqual(['student T']);
    expect(await names(u.office, 'adm')).toEqual([]);
    expect(await names(u.adminb, 'stud')).toEqual([]);
    expect(await names(u.platform, 'stud')).toEqual([]);
    expect((await as(u.student).get('/desk/people?q=par')).status).toBe(403);
    expect((await make(u.adminb, u.parent)).status).toBe(400);
    expect((await make(u.office, u.admin)).status).toBe(400);
  });
});

describe('saved replies', () => {
  it('belong to one desk and count their uses', async () => {
    const made = (await as(u.office).post('/desk/saved-replies').send({ title: 'Reset link', body: 'Hello {name}' })).body.data;
    expect((await as(u.admin).get('/desk/saved-replies')).body.data).toHaveLength(1);
    expect((await as(u.adminb).get('/desk/saved-replies')).body.data).toHaveLength(0);
    expect((await as(u.adminb).put(`/desk/saved-replies/${made.id}`).send({ title: 'x', body: 'y' })).status).toBe(404);
    expect((await as(u.adminb).delete(`/desk/saved-replies/${made.id}`)).status).toBe(404);
    const r = await ask(u.student);
    await reply(u.office, r.id, { body: 'Hello', savedReplyId: made.id });
    expect((await as(u.office).get('/desk/saved-replies')).body.data[0].uses).toBe(1);
    expect((await as(u.office).delete(`/desk/saved-replies/${made.id}`)).status).toBe(200);
    expect((await as(u.student).get('/desk/saved-replies')).status).toBe(403);
  });
});

describe('two people on one request', () => {
  it('shows staff who else is there, and never tells the person who asked', async () => {
    const r = await ask(u.student);
    const pulse = async (who, body = {}) => (await as(who).post(`/requests/${r.id}/pulse`).send(body)).body.data;
    expect((await pulse(u.office, { typing: true })).others).toEqual([]);
    const seen = await pulse(u.admin);
    expect(seen.others).toEqual([{ name: 'office T', typing: true }]);
    expect((await pulse(u.student)).others).toEqual([]);
    await reply(u.office, r.id, { body: 'Done' });
    expect((await pulse(u.admin)).version).toBeGreaterThan(seen.version);
    await pulse(u.office, { leaving: true });
    expect((await pulse(u.admin)).others).toEqual([]);
    expect((await as(u.classmate).post(`/requests/${r.id}/pulse`).send({})).status).toBe(404);
  });
});

describe('ratings and reports', () => {
  it('takes a rating only from the person who asked, and only when solved', async () => {
    const r = await ask(u.student);
    const rate = (who, body) => as(who).post(`/requests/${r.id}/rating`).send(body);
    expect((await rate(u.student, { good: true })).status).toBe(400);
    await reply(u.office, r.id, { body: 'Fixed', status: 'solved' });
    expect((await rate(u.office, { good: true })).status).toBe(403);
    expect((await rate(u.student, { good: true, comment: 'Quick' })).body.data.rating).toEqual({ good: true, comment: 'Quick' });
  });

  it('adds up a period, and shows people only to admins', async () => {
    await setUp();
    const a = await ask(u.student);
    await ask(u.classmate, { topic: 'fees' });
    await reply(u.office, a.id, { body: 'Fixed', status: 'solved' });
    await as(u.student).post(`/requests/${a.id}/rating`).send({ good: false });
    const range = `from=${new Date(Date.now() - DAY).toISOString()}&to=${new Date(Date.now() + 1000).toISOString()}`;
    const report = async (who) => (await as(who).get(`/desk/report?${range}`)).body.data;
    const seen = await report(u.admin);
    expect(seen).toMatchObject({ open: 1, late: 0, totals: { asked: 2, solved: 1, onTime: 100, rated: 1, good: 0 }, before: { asked: 0 }, schools: null });
    expect(seen.people).toEqual([expect.objectContaining({ name: 'office T', solved: 1 })]);
    expect((await report(u.office)).people).toBeNull();
    expect((await report(u.adminb)).totals.asked).toBe(0);
    const all = await report(u.platform);
    expect(all.totals.asked).toBe(0);
    expect(all.schools).toEqual([expect.objectContaining({ asked: 2, open: 1, passedOn: 0 })]);
    expect((await as(u.admin).get('/desk/report?from=x&to=y')).status).toBe(400);
  });

  it('tells school admins once when a month is ready', async () => {
    await ask(u.student);
    const now = new Date();
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 6));
    await announceReports(first);
    await announceReports(first);
    expect(await Notification.countDocuments({ user: u.admin.user._id, title: /^Help desk report/ })).toBe(1);
  });
});

describe('closing quiet requests', () => {
  it('closes an answered request after the chosen days, and a reply opens it again', async () => {
    await setUp({ autoSolveDays: 3 });
    const r = await ask(u.student);
    const open2 = await ask(u.classmate);
    await reply(u.office, r.id, { body: 'Is it fixed?' });
    expect((await sweep(new Date(Date.now() + 2 * DAY))).closed).toBe(0);
    expect((await sweep(new Date(Date.now() + 4 * DAY))).closed).toBe(1);
    expect((await get(u.student, r.id)).status).toBe('solved');
    expect((await get(u.classmate, open2.id)).status).toBe('open');
    expect((await reply(u.student, r.id, { body: 'No' })).status).toBe('open');
  });

  it('can be turned off', async () => {
    await setUp({ autoSolveDays: 0 });
    const r = await ask(u.student);
    await reply(u.office, r.id, { body: 'Is it fixed?' });
    expect((await sweep(new Date(Date.now() + 400 * DAY))).closed).toBe(0);
  });

  it('fills in requests made before reply times existed', async () => {
    const r = await ask(u.student);
    await SupportRequest.collection.updateOne({ number: r.number }, { $unset: { search: 1, dueAt: 1, waitingSince: 1, askerEmail: 1, priority: 1 } });
    expect((await sweep()).filled).toBe(1);
    expect((await as(u.office).get('/desk?q=student%40desk')).body.data.total).toBe(1);
    expect((await get(u.office, r.id)).dueAt).not.toBeNull();
  });
});

describe('requests a school leaves late', () => {
  const stored = (id) => SupportRequest.findById(id).lean();

  it('go to MySl8te two open days after the reply was due, and not before', async () => {
    const made = await ask(u.student);
    const { dueAt, passOnAt } = await stored(made.id);
    expect(passOnAt - dueAt).toBeGreaterThanOrEqual(DAY);
    expect((await sweep(new Date(passOnAt.getTime() - 1000))).passedOn).toBe(0);
    expect((await as(u.platform).get(`/requests/${made.id}`)).status).toBe(404);
    expect((await as(u.platform).get('/desk/waiting')).body.data).toEqual({ open: 0 });
    expect((await as(u.office).get('/desk/waiting')).body.data).toEqual({ open: 1 });

    sendPlatformMail.mockClear();
    expect((await sweep(passOnAt)).passedOn).toBe(1);
    expect((await sweep(passOnAt)).passedOn).toBe(0);
    const seen = (await as(u.platform).get(`/requests/${made.id}`)).body.data;
    expect(seen).toMatchObject({ level: 'platform', status: 'open', assignee: null });
    expect(new Date(seen.dueAt).getTime()).toBeGreaterThan(passOnAt.getTime());
    expect((await as(u.platform).get('/desk/waiting')).body.data).toEqual({ open: 1 });
    expect((await as(u.office).get('/desk/waiting')).body.data).toEqual({ open: 0 });
    expect((await as(u.office).get('/desk?view=platform')).body.data.requests).toHaveLength(1);
    expect(JSON.stringify((await as(u.student).get(`/requests/${made.id}`)).body)).toContain('the school had not replied in time');
    await settle(async () => (await Notification.countDocuments({ user: u.platform.user._id, title: /did not answer/ })) === 1);
    await settle(() => sendPlatformMail.mock.calls.some(([m]) => /did not answer/.test(m.subject)));
  });

  it('stay with the school once it has answered', async () => {
    const made = await ask(u.student);
    await as(u.office).post(`/requests/${made.id}/messages`).send({ body: 'Please try again' });
    expect((await stored(made.id)).passOnAt).toBeNull();
    expect((await sweep(new Date(Date.now() + 10 * DAY))).passedOn).toBe(0);
  });

  it('never move twice, and waiting at MySl8te does not pass them on again', async () => {
    const made = await ask(u.student);
    await as(u.office).post(`/requests/${made.id}/escalate`).send({ note: 'Not ours' });
    expect((await stored(made.id)).passOnAt).toBeNull();
    expect((await sweep(new Date(Date.now() + 60 * DAY))).passedOn).toBe(0);
  });

  it('include ones from before this rule', async () => {
    const made = await ask(u.student);
    await SupportRequest.collection.updateOne({ _id: (await stored(made.id))._id }, { $unset: { passOnAt: '' } });
    expect((await sweep()).passedOn).toBe(0);
    expect((await stored(made.id)).passOnAt).toBeInstanceOf(Date);
    expect((await sweep(new Date(Date.now() + 20 * DAY))).passedOn).toBe(1);
  });

  it('cannot be sent back to a school where nobody can answer', async () => {
    const made = await ask(u.adminb);
    expect(made.level).toBe('platform');
    const res = await as(u.platform).post(`/requests/${made.id}/send-back`).send({ note: 'Yours' });
    expect(res.status).toBe(400);
    expect((await stored(made.id)).level).toBe('platform');
  });

  it('are counted only for people with a desk', async () => {
    expect((await as(u.student).get('/desk/waiting')).status).toBe(403);
    expect((await open().get('/api/support/desk/waiting')).status).toBe(401);
  });
});
