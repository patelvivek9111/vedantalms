/**
 * Access-audit gap 8: course browsing lists only the caller's school, and
 * neither catalog shows instructor email addresses.
 */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /catalog-browse-scope\.example\.com/i;
const HOST_B = 'catalog-browse-b.test';

describe('Course browse stays inside one school', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let Course;
  let rootA;
  let rootB;
  let users;
  let tokens;

  const mkUser = (key, fields) =>
    User.create({ firstName: 'T', lastName: key, password: 'Password1!', email: `${key}@catalog-browse-scope.example.com`, ...fields });
  const dates = { startDate: new Date('2026-01-01'), endDate: new Date('2027-06-01'), subject: 'Math' };

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Catalog Browse Scope/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'CBSB' });
    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'CBS School B', code: 'CBSB', parentAccountId: null, institutionMode: 'school' });
    await AccountDomain.create({ rootAccountId: rootB._id, host: HOST_B, isPrimary: true, verifiedAt: new Date() });
    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    const inB = { rootAccountId: rootB._id, accountId: rootB._id };
    users = {
      teacherA: await mkUser('teacher-a', { role: 'teacher', ...inA }),
      studentA: await mkUser('student-a', { role: 'student', ...inA }),
      teacherB: await mkUser('teacher-b', { role: 'teacher', ...inB }),
      studentB: await mkUser('student-b', { role: 'student', ...inB }),
    };
    await Course.create({ title: 'Catalog Browse Scope A', description: 'A', instructor: users.teacherA._id, published: true, ...inA, catalog: { ...dates, isPublic: true } });
    await Course.create({ title: 'Catalog Browse Scope B', description: 'B', instructor: users.teacherB._id, published: true, ...inB, catalog: { ...dates, isPublic: true } });
    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterAll(async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Catalog Browse Scope/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'CBSB' });
  });

  const get = (path, key) => {
    const r = request(app).get(path);
    const scoped = /B$/.test(key) ? r.set('Host', HOST_B) : r.set('Host', 'localhost').query({ account: rootA.code });
    return key && tokens[key] ? scoped.set('Authorization', `Bearer ${tokens[key]}`) : scoped;
  };
  const titles = (res) => (Array.isArray(res.body) ? res.body : res.body.data || []).map((c) => c.title).filter((t) => /Catalog Browse Scope/.test(t));

  it.each(['studentA', 'teacherA'])('%s browses only School A courses', async (key) => {
    const res = await get('/api/courses/available/browse', key);
    expect(res.status).toBe(200);
    expect(titles(res)).toEqual(['Catalog Browse Scope A']);
  });

  it('School B browses only School B courses', async () => {
    const res = await get('/api/courses/available/browse', 'studentB');
    expect(titles(res)).toEqual(['Catalog Browse Scope B']);
  });

  it('browse shows the instructor name but not their email', async () => {
    const res = await get('/api/courses/available/browse', 'studentA');
    const course = res.body.data.find((c) => c.title === 'Catalog Browse Scope A');
    expect(course.instructor.firstName).toBe('T');
    expect(course.instructor.email).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/catalog-browse-scope\.example\.com/);
  });

  it('browse sends the course colour and flags only join requests that are still waiting', async () => {
    const mine = async () => (await get('/api/courses/available/browse', 'studentA')).body.data.find((c) => c.title === 'Catalog Browse Scope A');
    const setRequest = (status) =>
      Course.updateOne({ title: 'Catalog Browse Scope A' }, { $set: { enrollmentRequests: [{ student: users.studentA._id, status }] } });

    await setRequest('pending');
    expect(await mine()).toMatchObject({ defaultColor: '#556B2F', hasEnrollmentRequest: true });
    await setRequest('denied');
    expect((await mine()).hasEnrollmentRequest).toBe(false);
  });

  it('the public catalog does not show instructor emails to visitors', async () => {
    const res = await get('/api/catalog', null);
    expect(res.status).toBe(200);
    expect(titles(res)).toEqual(['Catalog Browse Scope A']);
    expect(JSON.stringify(res.body)).not.toMatch(/catalog-browse-scope\.example\.com/);
  });
});
