// A demo school: only its own dates can be moved, only by the MySl8te team, and its people are never emailed.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { withoutDemoPeople } = require('../../../utils/demoRecipients');

const PW = 'Password1!';
const DOMAIN = '@demoschool.example.com';
const id = () => new mongoose.Types.ObjectId();
const AT = '2026-06-26T14:15:00.000Z';
const MARKED = '2026-06-28T10:31:00.000Z';
const LOADED = new Date('2026-12-01T09:00:00.000Z');
const COLLECTIONS = ['courses', 'modules', 'groupsets', 'assignments', 'submissions', 'fileassets', 'notifications', 'threads', 'discussionreplies', 'announcements', 'polls'];

let app;
let Account;
let User;
let boss;
let demo;
let real;

const call = (method, path, body, token = boss, code) => {
  let r = request(app)[method](`/api${path}`).set('Host', 'localhost');
  if (token) r = r.set('Authorization', `Bearer ${token}`);
  if (code) r = r.set('X-Account-Code', code);
  return body ? r.send(body) : r;
};
const login = async (name, code) => (await call('post', '/auth/login', { email: `${name}${DOMAIN}`, password: PW }, null, code)).body.token;
const make = async (over) =>
  (await call('post', '/platform/accounts', { institutionMode: 'school', adminPassword: PW, adminFirstName: 'Meera', adminLastName: 'K', ...over })).body.data.account;
const col = (name) => mongoose.connection.db.collection(name);
const find = (name, _id) => col(name).findOne({ _id });

/** One marked piece of work, one discussion and one notice, all stamped with the moment they were loaded. */
async function course(school) {
  const x = { school: new mongoose.Types.ObjectId(String(school._id)), course: id(), module: id(), work: id(), sub: id(), file: id(), teacher: id(), student: id(), note: id(), thread: id(), reply: id() };
  const own = { rootAccountId: x.school, fixture: 'demoSchool', createdAt: LOADED, updatedAt: LOADED };
  await col('users').insertMany([x.teacher, x.student].map((_id, i) => ({ _id, email: `${_id}${DOMAIN}`, role: i ? 'student' : 'teacher', rootAccountId: x.school })));
  await col('courses').insertOne({ _id: x.course, ...own, instructor: x.teacher, students: [x.student] });
  await col('modules').insertOne({ _id: x.module, ...own, course: x.course });
  await col('assignments').insertOne({ _id: x.work, ...own, module: x.module });
  await col('fileassets').insertOne({ _id: x.file, ...own, storageKey: String(x.file), originalName: 'Scan 1 Dec 1.pdf' });
  await col('submissions').insertOne({ _id: x.sub, ...own, assignment: x.work, student: x.student, submittedAt: LOADED, gradedAt: LOADED, grade: 8, fileAssets: [x.file] });
  await col('notifications').insertOne({ _id: x.note, fixture: 'demoSchool', user: x.teacher, relatedId: x.sub, read: false, createdAt: LOADED });
  await col('threads').insertOne({ _id: x.thread, ...own, course: x.course });
  await col('discussionreplies').insertOne({ _id: x.reply, ...own, threadId: x.thread, authorId: x.student, content: '<p>Hello &amp; welcome</p>' });
  x.body = {
    submissions: { [x.sub]: { at: AT, marked: MARKED } },
    work: { [x.work]: { at: AT } },
    discussions: { [x.thread]: { at: AT, posts: [{ by: String(x.student), text: 'Hello &amp; welcome', at: MARKED }] } },
  };
  return x;
}
const move = (school, x, body = x.body, token) => call('post', `/platform/accounts/${school._id}/courses/${x.course}/demo-dates`, body, token);

async function clean() {
  await Promise.all([
    Account.deleteMany({ code: /^DEMOT/ }),
    ...COLLECTIONS.map((c) => col(c).deleteMany({ fixture: 'demoSchool' })),
    col('users').deleteMany({ email: /@demoschool\.example\.com$/ }),
    col('pseudonyms').deleteMany({ uniqueId: /@demoschool\.example\.com$/ }),
  ]);
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  Account = require('../../../models/account.model');
  User = require('../../../models/user.model');
});
beforeEach(async () => {
  await clean();
  clearTenantCache();
  const root = await ensureDefaultRootAccount();
  await User.create({ firstName: 'Pat', lastName: 'Boss', email: `boss${DOMAIN}`, password: PW, role: 'platform_admin', rootAccountId: root._id, accountId: root._id });
  boss = await login('boss');
  demo = await make({ name: 'Demo', code: 'DEMOT1', adminEmail: `head${DOMAIN}`, isDemo: true });
  real = await make({ name: 'Real', code: 'DEMOT2', adminEmail: `real${DOMAIN}` });
});

test('moves the dates of work, and nothing else about it', async () => {
  const x = await course(demo);
  const r = await move(demo, x);
  expect(r.status).toBe(200);
  expect(r.body.data.skipped).toEqual([]);
  const s = await find('submissions', x.sub);
  expect(s.submittedAt.toISOString()).toBe(AT);
  expect(s.gradedAt.toISOString()).toBe(MARKED);
  expect(s.grade).toBe(8);
  expect((await find('fileassets', x.file)).originalName).toBe('Scan 26 Jun 1.pdf');
  expect((await find('assignments', x.work)).createdAt.toISOString()).toBe(AT);
  expect((await find('discussionreplies', x.reply)).createdAt.toISOString()).toBe(MARKED);
  expect(await find('notifications', x.note)).toMatchObject({ createdAt: new Date(AT), read: true });
});

test('team work, which has no module, gets its dates too', async () => {
  const x = await course(demo);
  const teams = id();
  await col('groupsets').insertOne({ _id: teams, fixture: 'demoSchool', course: x.course });
  await col('assignments').updateOne({ _id: x.work }, { $unset: { module: 1 }, $set: { groupSet: teams } });
  expect((await move(demo, x)).body.data.skipped).toEqual([]);
  expect((await find('assignments', x.work)).createdAt.toISOString()).toBe(AT);
  expect((await find('submissions', x.sub)).submittedAt.toISOString()).toBe(AT);
});

test('a real school is refused, and cannot be turned into a demo', async () => {
  const x = await course(real);
  expect((await move(real, x)).status).toBe(403);
  await call('patch', `/platform/accounts/${real._id}`, { isDemo: true });
  const saved = await Account.findById(real._id);
  saved.isDemo = true;
  await saved.save();
  await Account.updateOne({ _id: real._id }, { $set: { isDemo: true } });
  expect((await Account.findById(real._id)).isDemo).toBe(false);
  expect((await move(real, x)).status).toBe(403);
  expect((await find('submissions', x.sub)).submittedAt).toEqual(LOADED);
});

test('work of another school is left alone, even when a demo names it', async () => {
  const theirs = await course(real);
  const mine = await course(demo);
  expect((await move(demo, theirs)).status).toBe(404);
  const r = await move(demo, mine, theirs.body);
  expect(r.body.data.skipped).toHaveLength(3);
  expect((await find('submissions', theirs.sub)).submittedAt).toEqual(LOADED);
  expect((await find('assignments', theirs.work)).createdAt).toEqual(LOADED);
  expect((await find('discussionreplies', theirs.reply)).createdAt).toEqual(LOADED);
  expect((await find('notifications', theirs.note)).read).toBe(false);
});

test('only the MySl8te team can do it, with real dates that have passed', async () => {
  const x = await course(demo);
  expect((await move(demo, x, x.body, await login('head', 'DEMOT1'))).status).toBe(403);
  for (const at of ['2099-01-01T00:00:00.000Z', 'soon', { $gt: '' }]) {
    expect((await move(demo, x, { submissions: { [x.sub]: { at } } })).status).toBe(400);
  }
  expect((await move(demo, x, { submissions: { nope: { at: AT } } })).status).toBe(400);
});

test('nobody in a demo school is emailed, and a real login still is', async () => {
  const head = `head${DOMAIN}`;
  const other = `real${DOMAIN}`;
  expect(await withoutDemoPeople([head, other, 'someone@else.example.com'])).toEqual([other, 'someone@else.example.com']);
  expect(await withoutDemoPeople('guardian@else.example.com', demo._id)).toEqual([]);
  expect(await withoutDemoPeople('guardian@else.example.com', real._id)).toEqual(['guardian@else.example.com']);
  await User.create({ firstName: 'Also', lastName: 'Real', email: head, password: PW, role: 'teacher', rootAccountId: real._id, accountId: real._id });
  expect(await withoutDemoPeople(head)).toEqual([head]);
});

test('email is stopped before anything is sent', async () => {
  const { sendEmail } = require('../../../utils/emailService');
  const { sendPlatformMail } = require('../../../utils/contactFormMail');
  expect(await sendEmail(`head${DOMAIN}`, 'Hi', '<p>Hi</p>')).toMatchObject({ success: false, code: 'DEMO_SCHOOL' });
  expect(await sendPlatformMail({ to: `head${DOMAIN}`, subject: 'Hi', text: 'Hi', html: 'Hi' })).toMatchObject({ code: 'DEMO_SCHOOL' });
});
