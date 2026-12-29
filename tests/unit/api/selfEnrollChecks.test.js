/**
 * Access-audit gap 4: catalog self-enrollment checks the school, the course's
 * "Allow teacher enrollment" setting and its enrollment deadline.
 */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { selfEnrollRefusal } = require('../../../utils/courseSelfEnroll');

const DOMAIN = /self-enroll-checks\.example\.com/i;
const HOST_B = 'self-enroll-b.test';
const DAY = 24 * 60 * 60 * 1000;

describe('Course self-enrollment checks', () => {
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
    User.create({ firstName: 'T', lastName: key, password: 'Password1!', email: `${key}@self-enroll-checks.example.com`, ...fields });

  const mkCourse = (catalog = {}) =>
    Course.create({
      title: 'Self Enroll Checks A',
      description: 'A',
      instructor: users.instructorA._id,
      published: true,
      rootAccountId: rootA._id,
      accountId: rootA._id,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2027-06-01'), subject: 'Math', isPublic: true, ...catalog },
    });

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
    await Course.deleteMany({ title: /Self Enroll Checks/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'SECB' });
    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'SEC School B', code: 'SECB', parentAccountId: null, institutionMode: 'school' });
    await AccountDomain.create({ rootAccountId: rootB._id, host: HOST_B, isPrimary: true, verifiedAt: new Date() });
    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    const inB = { rootAccountId: rootB._id, accountId: rootB._id };
    users = {
      instructorA: await mkUser('instructor-a', { role: 'teacher', ...inA }),
      teacherA: await mkUser('teacher-a', { role: 'teacher', ...inA }),
      studentA: await mkUser('student-a', { role: 'student', ...inA }),
      studentB: await mkUser('student-b', { role: 'student', ...inB }),
    };
    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterAll(async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Self Enroll Checks/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'SECB' });
  });

  const enroll = (key, course) => {
    const r = request(app).post(`/api/courses/${course._id}/enroll`);
    const scoped = /B$/.test(key) ? r.set('Host', HOST_B) : r.set('Host', 'localhost').query({ account: rootA.code });
    return scoped.set('Authorization', `Bearer ${tokens[key]}`).send({});
  };
  const roster = async (course) => (await Course.collection.findOne({ _id: course._id })).students.map(String);

  it('a student of the same school can still enroll', async () => {
    const course = await mkCourse();
    const res = await enroll('studentA', course);
    expect(res.status).toBe(200);
    expect(await roster(course)).toContain(String(users.studentA._id));
  });

  it("a teacher cannot join another teacher's course unless the course allows it", async () => {
    const course = await mkCourse();
    const res = await enroll('teacherA', course);
    expect(res.status).toBe(403);
    expect(res.body.joinState).toBe('teacher_enrollment_not_allowed');
    expect(await roster(course)).not.toContain(String(users.teacherA._id));
  });

  it('a teacher can join when "Allow teacher enrollment" is on', async () => {
    const course = await mkCourse({ allowTeacherEnrollment: true });
    const res = await enroll('teacherA', course);
    expect(res.status).toBe(200);
    expect(await roster(course)).toContain(String(users.teacherA._id));
  });

  it('nobody can self-enroll after the enrollment deadline day', async () => {
    const course = await mkCourse({ enrollmentDeadline: new Date(Date.now() - 3 * DAY) });
    const res = await enroll('studentA', course);
    expect(res.status).toBe(403);
    expect(res.body.joinState).toBe('enrollment_deadline_passed');
    expect(await roster(course)).toHaveLength(0);
  });

  it('the deadline day itself still counts', () => {
    const deadline = new Date('2026-09-01T00:00:00Z');
    const course = { published: true, catalog: { isPublic: true, enrollmentDeadline: deadline } };
    const base = { userRole: 'student', course, enrollmentSource: 'catalog' };
    expect(selfEnrollRefusal({ ...base, now: new Date('2026-09-01T18:00:00Z') })).toBeNull();
    expect(selfEnrollRefusal({ ...base, now: new Date('2026-09-02T01:00:00Z') })?.statusCode).toBe(403);
  });

  it("a student from another school cannot join this school's course", async () => {
    const course = await mkCourse();
    const res = await enroll('studentB', course);
    expect([403, 404]).toContain(res.status);
    expect(await roster(course)).toHaveLength(0);
  });

  it('the school check refuses even when the request reaches the function directly', () => {
    const course = { rootAccountId: rootA._id, catalog: {} };
    const r = selfEnrollRefusal({ userRole: 'student', userRootAccountId: rootB._id, course, enrollmentSource: 'qr' });
    expect(r.statusCode).toBe(404);
    expect(selfEnrollRefusal({ userRole: 'student', userRootAccountId: rootA._id, course, enrollmentSource: 'qr' })).toBeNull();
  });

  it('a join code or QR from the instructor still works for teachers', () => {
    const course = { rootAccountId: rootA._id, catalog: {} };
    expect(selfEnrollRefusal({ userRole: 'teacher', userRootAccountId: rootA._id, course, enrollmentSource: 'qr' })).toBeNull();
  });
});
