// Help requests: who sees what, how a request moves between a school and MySl8te, signed-out links, notices.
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
const DOMAIN = '@support.example.com';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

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
/** Notices go out after the response. */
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
  ];
  await Promise.all(models.map((m) => m.init()));
  clearTenantCache();
  await User.deleteMany({ email: /@support\.example\.com$/ });
  schoolA = await ensureDefaultRootAccount();
  await Account.deleteMany({ code: 'SUPPORTB' });
  schoolB = await Account.create({ name: 'Support College B', code: 'SUPPORTB', parentAccountId: null, institutionMode: 'college' });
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
  sendPlatformMail.mockClear();
  await Promise.all([...models.map((m) => m.deleteMany({})), Notification.deleteMany({})]);
});

describe('asking for help', () => {
  it('sends a student request to the school desk and tells its staff', async () => {
    const made = await ask(u.student);
    expect(made).toMatchObject({ level: 'school', status: 'open', viewer: 'requester', subject: 'My mark is missing' });
    expect(made.number).toBeGreaterThan(1000);
    await settle(async () => (await Notification.countDocuments({ user: { $in: [u.office.user._id, u.admin.user._id] } })) === 2);
    expect(await Notification.countDocuments({ user: u.teacher.user._id })).toBe(0);
    expect(sendPlatformMail).not.toHaveBeenCalled();
  });

  it.each(['parent', 'accountant', 'teacher', 'office'])('lets a %s ask and see their own request', async (name) => {
    const made = await ask(u[name]);
    const mine = await as(u[name]).get('/requests');
    expect(mine.body.data.requests.map((r) => r.id)).toEqual([made.id]);
    expect((await as(u[name]).get(`/requests/${made.id}`)).status).toBe(200);
  });

  it('sends a school admin request straight to MySl8te', async () => {
    expect(await ask(u.admin)).toMatchObject({ level: 'platform' });
    await settle(() => sendPlatformMail.mock.calls.length === 1);
    const mail = sendPlatformMail.mock.calls[0][0];
    expect(`${mail.subject}${mail.text}${mail.html}`).not.toMatch(/My mark is missing|handed it in/);
  });

  it('gives each request its own number', async () => {
    const made = await Promise.all([1, 2, 3, 4, 5].map(() => ask(u.student)));
    expect(new Set(made.map((m) => m.number)).size).toBe(5);
  });

  it.each([
    [{ topic: 'nope' }],
    [{ subject: '  ' }],
    [{ message: '' }],
    [{ message: 'x'.repeat(5001) }],
    [{ subject: { $gt: '' } }],
  ])('refuses a bad form %#', async (bad) => {
    expect((await as(u.student).post('/requests').send(form(bad))).status).toBe(400);
  });

  it('needs a sign-in', async () => {
    expect((await open().get('/api/support/requests')).status).toBe(401);
    expect((await open().post('/api/support/requests').send(form())).status).toBe(401);
  });
});

describe('who can see a request', () => {
  it('hides it from classmates, teachers, other schools and MySl8te', async () => {
    const { id } = await ask(u.student);
    for (const name of ['classmate', 'teacher', 'parent', 'adminb', 'platform']) {
      expect((await as(u[name]).get(`/requests/${id}`)).status).toBe(404);
      expect((await as(u[name]).post(`/requests/${id}/messages`).send({ body: 'hi' })).status).toBe(404);
      expect((await as(u[name]).patch(`/requests/${id}`).send({ status: 'solved' })).status).toBe(404);
    }
    expect((await as(u.office).get(`/requests/${id}`)).body.data).toMatchObject({ viewer: 'school', requester: { name: 'student T' } });
  });

  it('keeps the desk to staff, and each school to its own list', async () => {
    await ask(u.student);
    for (const name of ['student', 'teacher', 'parent', 'accountant']) expect((await as(u[name]).get('/desk')).status).toBe(403);
    expect((await as(u.office).get('/desk')).body.data.requests).toHaveLength(1);
    expect((await as(u.adminb).get('/desk')).body.data.requests).toHaveLength(0);
    expect((await as(u.platform).get('/desk')).body.data.requests).toHaveLength(0);
  });

  it('keeps an admin request away from office staff', async () => {
    const { id } = await ask(u.admin);
    expect((await as(u.office).get(`/requests/${id}`)).status).toBe(404);
    expect((await as(u.office).get('/desk?view=platform')).body.data.requests).toHaveLength(0);
  });

  it('never shows staff notes to the person who asked', async () => {
    const { id } = await ask(u.student);
    const noted = await as(u.office).post(`/requests/${id}/messages`).send({ body: 'SECRET NOTE', internal: true });
    expect(noted.body.data.messages.at(-1)).toMatchObject({ internal: true, body: 'SECRET NOTE' });
    expect(noted.body.data.status).toBe('open');
    const seen = await as(u.student).get(`/requests/${id}`);
    expect(JSON.stringify(seen.body)).not.toContain('SECRET NOTE');
    expect(seen.body.data.requester).toBeUndefined();
    expect(await Notification.countDocuments({ user: u.student.user._id })).toBe(0);
  });

  it('does not let the person who asked write a staff note or change the desk fields', async () => {
    const { id } = await ask(u.student);
    const res = await as(u.student).post(`/requests/${id}/messages`).send({ body: 'hello', internal: true, status: 'solved' });
    expect(res.body.data.messages.at(-1)).toMatchObject({ internal: false, from: 'requester' });
    expect(res.body.data.status).toBe('open');
    expect((await as(u.student).patch(`/requests/${id}`).send({ status: 'solved' })).status).toBe(403);
    expect((await as(u.student).post(`/requests/${id}/escalate`).send({ note: 'x' })).status).toBe(403);
  });
});

describe('answering', () => {
  it('goes to waiting on a reply, open again on an answer, and solved when asked', async () => {
    const { id } = await ask(u.student);
    const answered = await as(u.office).post(`/requests/${id}/messages`).send({ body: 'Which course?' });
    expect(answered.body.data).toMatchObject({ status: 'waiting', assignee: { name: 'office T' } });
    await settle(async () => (await Notification.countDocuments({ user: u.student.user._id })) === 1);
    expect((await as(u.student).post(`/requests/${id}/messages`).send({ body: 'Maths' })).body.data.status).toBe('open');
    const solved = await as(u.office).post(`/requests/${id}/messages`).send({ body: 'Fixed', status: 'solved' });
    expect(solved.body.data.status).toBe('solved');
    expect((await as(u.student).post(`/requests/${id}/messages`).send({ body: 'Still wrong' })).body.data).toMatchObject({ status: 'open', solvedAt: null });
    expect((await as(u.student).post(`/requests/${id}/messages`).send({ solved: true })).body.data.status).toBe('solved');
  });

  it('assigns only to people at the desk', async () => {
    const { id } = await ask(u.student);
    const staff = (await as(u.admin).get(`/requests/${id}/staff`)).body.data.map((s) => s.id);
    expect(staff).toEqual(expect.arrayContaining([String(u.office.user._id), String(u.admin.user._id)]));
    expect(staff).not.toContain(String(u.adminb.user._id));
    expect((await as(u.admin).patch(`/requests/${id}`).send({ assigneeId: String(u.office.user._id) })).body.data.assignee.name).toBe('office T');
    expect((await as(u.office).get('/desk?view=mine')).body.data.requests).toHaveLength(1);
    expect((await as(u.admin).patch(`/requests/${id}`).send({ assigneeId: String(u.teacher.user._id) })).status).toBe(400);
  });

  it('refuses to save over a change made at the same moment', async () => {
    const { id } = await ask(u.student);
    const [first, second] = await Promise.all([SupportRequest.findById(id), SupportRequest.findById(id)]);
    first.increment();
    await first.save();
    second.increment();
    await expect(second.save()).rejects.toMatchObject({ name: 'VersionError' });
  });

  it('finds requests by number, person and words, and treats symbols as text', async () => {
    const made = await ask(u.student);
    const find = async (q) => (await as(u.office).get(`/desk?q=${encodeURIComponent(q)}`)).body.data.total;
    expect(await find(String(made.number))).toBe(1);
    expect(await find('student')).toBe(1);
    expect(await find('MISSING')).toBe(1);
    expect(await find('.*')).toBe(0);
    expect((await as(u.office).get('/desk?view=constructor')).body.data.view).toBe('open');
  });
});

describe('passing a request to MySl8te', () => {
  it('opens it to MySl8te, keeps notes with staff, and can come back', async () => {
    const { id } = await ask(u.student);
    expect((await as(u.office).post(`/requests/${id}/escalate`).send({})).status).toBe(400);
    const sent = await as(u.office).post(`/requests/${id}/escalate`).send({ note: 'Tried a refresh' });
    expect(sent.body.data).toMatchObject({ level: 'platform', status: 'open' });
    expect((await as(u.office).get('/desk?view=platform')).body.data.requests).toHaveLength(1);

    const atPlatform = await as(u.platform).get(`/requests/${id}`);
    expect(JSON.stringify(atPlatform.body)).toContain('Tried a refresh');
    await as(u.platform).post(`/requests/${id}/messages`).send({ body: 'PLATFORM ONLY', internal: true });
    expect(JSON.stringify((await as(u.office).get(`/requests/${id}`)).body)).not.toContain('PLATFORM ONLY');

    expect((await as(u.platform).post(`/requests/${id}/send-back`).send({ note: 'Please re-post the grade' })).status).toBe(200);
    expect((await as(u.platform).get(`/requests/${id}`)).status).toBe(404);
    expect(JSON.stringify((await as(u.office).get(`/requests/${id}`)).body)).toContain('Please re-post the grade');
    const student = JSON.stringify((await as(u.student).get(`/requests/${id}`)).body);
    expect(student).toContain('Sent to MySl8te');
    expect(student).not.toMatch(/Tried a refresh|PLATFORM ONLY|re-post the grade/);
  });
});

describe('files', () => {
  it('stores a picture and shows it only to people on the request', async () => {
    const res = await as(u.student).post('/requests').field('topic', 'files').field('subject', 'Error').field('message', 'See picture').attach('files', PNG, 'error.png');
    expect(res.status).toBe(201);
    const [file] = res.body.data.messages[0].files;
    expect(file).toMatchObject({ name: 'error.png', type: 'image/png' });
    const url = `/requests/${res.body.data.id}/files/${file.id}`;
    const got = await as(u.office).get(url);
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toContain('image/png');
    expect((await as(u.classmate).get(url)).status).toBe(404);
    expect((await as(u.adminb).get(url)).status).toBe(404);
    const other = await ask(u.classmate);
    expect((await as(u.classmate).get(`/requests/${other.id}/files/${file.id}`)).status).toBe(404);
  });

  it('refuses a file type that is not on the list', async () => {
    const res = await as(u.student).post('/requests').field('topic', 'files').field('subject', 'Error').field('message', 'x').attach('files', Buffer.from('<script>'), 'x.html');
    expect(res.status).toBe(400);
  });
});

describe('asking without signing in', () => {
  const guest = (extra = {}) => open().post('/api/support/guest').send({ name: 'Lost Parent', email: 'lost@else.example.com', ...form({ topic: 'sign-in' }), ...extra });

  it('goes to the chosen school, and the private link opens it', async () => {
    const made = await guest({ schoolCode: schoolA.code });
    expect(made.status).toBe(201);
    expect(made.body.data.level).toBe('school');
    const { token } = made.body.data;
    await settle(() => sendPlatformMail.mock.calls.length === 1);
    expect(sendPlatformMail.mock.calls[0][0].to).toBe('lost@else.example.com');
    expect(sendPlatformMail.mock.calls[0][0].text).toContain('/help/track#');

    const seen = await open().get('/api/support/guest').set('X-Support-Token', token);
    expect(seen.body.data).toMatchObject({ viewer: 'requester', number: made.body.data.number });
    expect((await as(u.office).get('/desk')).body.data.requests[0]).toMatchObject({ from: 'Lost Parent', role: 'Not signed in' });
    const back = await open().post('/api/support/guest/messages').set('X-Support-Token', token).send({ body: 'Any news?' });
    expect(back.body.data.messages).toHaveLength(2);
  });

  it('goes to MySl8te when no school is chosen, and no school can see it', async () => {
    await guest();
    expect((await as(u.platform).get('/desk')).body.data.requests).toHaveLength(1);
    for (const name of ['admin', 'adminb', 'office']) {
      for (const view of ['open', 'platform']) expect((await as(u[name]).get(`/desk?view=${view}`)).body.data.requests).toHaveLength(0);
    }
  });

  it('rejects altered links, and links to signed-in requests', async () => {
    const { token } = (await guest()).body.data;
    const get = (t) => open().get('/api/support/guest').set('X-Support-Token', t);
    expect((await get(`${token.slice(0, -2)}AA`)).status).toBe(404);
    expect((await get(token.split('.')[0])).status).toBe(404);
    expect((await get('')).status).toBe(404);
    const { guestTokenFor } = require('../../../services/support/supportNotify.service');
    expect((await get(guestTokenFor((await ask(u.student)).id))).status).toBe(404);
  });

  it('checks the email and school, and drops what robots send', async () => {
    expect((await guest({ email: 'nope' })).status).toBe(400);
    expect((await guest({ email: 'a@b.example.com, c@d.example.com' })).status).toBe(400);
    expect((await guest({ schoolCode: 'NOSUCHSCHOOL' })).status).toBe(400);
    expect((await guest({ website: 'spam' })).status).toBe(201);
    expect(await SupportRequest.countDocuments()).toBe(0);
  });
});

describe('school contact details', () => {
  it('lets only an admin change them, for their own school', async () => {
    const body = { contactName: 'Front office', email: 'office@school.example.com', phone: '1800 000', links: [{ label: 'Policy', url: 'https://school.example.com' }] };
    expect((await as(u.office).put('/settings').send(body)).status).toBe(403);
    expect((await as(u.student).put('/settings').send(body)).status).toBe(403);
    expect((await as(u.admin).put('/settings').send(body)).status).toBe(200);
    expect((await as(u.student).get('/settings')).body.data).toMatchObject({ contactName: 'Front office', goesTo: 'school', canAnswer: false });
    expect((await as(u.adminb).get('/settings')).body.data).toMatchObject({ contactName: '', goesTo: 'platform', canAnswer: true });
    // eslint-disable-next-line no-script-url
    expect((await as(u.admin).put('/settings').send({ links: [{ label: 'x', url: 'javascript:alert(1)' }] })).status).toBe(400);
  });
});

describe('service notices and guide feedback', () => {
  it('lets only MySl8te post a notice, and shows it to everyone', async () => {
    const body = { title: 'Slow uploads', message: 'We are looking into it.', state: 'investigating' };
    expect((await as(u.admin).post('/notices').send(body)).status).toBe(403);
    const made = await as(u.platform).post('/notices').send(body);
    expect(made.status).toBe(201);
    let status = (await open().get('/api/support/status')).body.data;
    expect(status).toMatchObject({ services: { app: true, database: true }, current: [{ title: 'Slow uploads' }], past: [] });
    await as(u.platform).patch(`/notices/${made.body.data.id}`).send({ ...body, state: 'resolved' });
    status = (await open().get('/api/support/status')).body.data;
    expect(status.current).toHaveLength(0);
    expect(status.past[0].resolvedAt).toBeTruthy();
    expect((await as(u.platform).delete(`/notices/${made.body.data.id}`)).status).toBe(200);
  });

  it('counts one answer per browser', async () => {
    const vote = (helpful, extra) => open().post('/api/support/articles/reset-your-password/feedback').send({ helpful, voter: 'a'.repeat(20), ...extra });
    expect((await vote(true)).status).toBe(200);
    await vote(false, { comment: 'No email came' });
    expect((await vote('yes')).status).toBe(400);
    expect((await as(u.admin).get('/article-feedback')).status).toBe(403);
    const report = (await as(u.platform).get('/article-feedback')).body.data;
    expect(report.totals).toEqual([{ slug: 'reset-your-password', yes: 0, no: 1 }]);
    expect(report.comments[0].comment).toBe('No email came');
  });
});
