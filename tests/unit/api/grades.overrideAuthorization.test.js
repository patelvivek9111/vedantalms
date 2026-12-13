/**
 * Final-grade override endpoints must be limited to the course instructor and
 * same-school grade staff, in every COURSE_ACCESS_MODE.
 */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /grade-override-authz\.example\.com/i;
const HOST_B = 'grade-override-b.test';

describe('Final-grade override authorization', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let Course;
  let Override;
  let rootA;
  let rootB;
  let courseA;
  let users;
  let tokens;
  const previousMode = process.env.COURSE_ACCESS_MODE;

  const mkUser = (key, fields) =>
    User.create({
      firstName: 'T',
      lastName: key,
      password: 'Password1!',
      email: `${key}@grade-override-authz.example.com`,
      ...fields,
    });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Override = require('../../../models/courseStudentGradeOverride.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Grade Override Authz/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'GOAUTHB' });

    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'GO School B', code: 'GOAUTHB', parentAccountId: null, institutionMode: 'school' });
    await AccountDomain.create({ rootAccountId: rootB._id, host: HOST_B, isPrimary: true, verifiedAt: new Date() });

    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    const inB = { rootAccountId: rootB._id, accountId: rootB._id };
    users = {
      instructorA: await mkUser('instructor-a', { role: 'teacher', ...inA }),
      otherTeacherA: await mkUser('other-teacher-a', { role: 'teacher', ...inA }),
      taA: await mkUser('ta-a', { role: 'teaching_assistant', ...inA }),
      studentA: await mkUser('student-a', { role: 'student', ...inA }),
      classmateA: await mkUser('classmate-a', { role: 'student', ...inA }),
      outsiderA: await mkUser('outsider-a', { role: 'student', ...inA }),
      adminA: await mkUser('admin-a', { role: 'admin', ...inA }),
      adminB: await mkUser('admin-b', { role: 'admin', ...inB }),
      teacherB: await mkUser('teacher-b', { role: 'teacher', ...inB }),
      studentB: await mkUser('student-b', { role: 'student', ...inB }),
    };

    courseA = await Course.create({
      title: 'Grade Override Authz A',
      description: 'A',
      instructor: users.instructorA._id,
      teachingAssistants: [users.taA._id],
      students: [users.studentA._id, users.classmateA._id],
      published: true,
      ...inA,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-01'), subject: 'Math' },
    });

    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterEach(async () => {
    if (previousMode === undefined) delete process.env.COURSE_ACCESS_MODE;
    else process.env.COURSE_ACCESS_MODE = previousMode;
    if (courseA) await Override.deleteMany({ course: courseA._id });
  });

  afterAll(async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Grade Override Authz/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'GOAUTHB' });
  });

  const urlFor = (studentKey = 'studentA') =>
    `/api/grades/course/${courseA._id}/students/${users[studentKey]._id}/grade-override`;
  const homeOf = (key) => (/B$/.test(key) ? 'B' : 'A');
  const as = (req, key) => {
    const r = homeOf(key) === 'B' ? req.set('Host', HOST_B) : req.set('Host', 'localhost').query({ account: rootA.code });
    return r.set('Authorization', `Bearer ${tokens[key]}`);
  };
  const put = (key, body = { finalPercent: 100, letterGrade: 'A', reason: 'test' }, studentKey) =>
    as(request(app).put(urlFor(studentKey)), key).send(body);
  const active = () => Override.findOne({ course: courseA._id, student: users.studentA._id, active: true }).lean();

  describe.each(['log', 'enforce', 'off'])('COURSE_ACCESS_MODE=%s', (mode) => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = mode;
    });

    it('the course instructor can set, read and clear an override', async () => {
      expect((await put('instructorA')).status).toBe(200);
      expect((await active()).finalPercent).toBe(100);

      const got = await as(request(app).get(urlFor()), 'instructorA');
      expect(got.status).toBe(200);
      expect(got.body.data.finalPercent).toBe(100);

      expect((await as(request(app).delete(urlFor()), 'instructorA')).status).toBe(200);
      expect(await active()).toBeNull();
    });

    it("the school's own admin can set an override", async () => {
      expect((await put('adminA')).status).toBe(200);
      expect((await active()).finalPercent).toBe(100);
    });

    it.each(['studentA', 'classmateA', 'outsiderA', 'otherTeacherA', 'taA'])(
      'same-school %s is refused and nothing is written',
      async (key) => {
        const res = await put(key);
        expect(res.status).toBe(403);
        expect(await active()).toBeNull();
      }
    );

    it.each(['adminB', 'teacherB', 'studentB'])(
      '%s from another school gets 404 and nothing is written',
      async (key) => {
        const res = await put(key);
        expect(res.status).toBe(404);
        expect(await active()).toBeNull();
      }
    );

    it('a student cannot read or clear an override, even their own', async () => {
      await put('instructorA', { finalPercent: 55, reason: 'set by teacher' });
      expect((await as(request(app).get(urlFor()), 'studentA')).status).toBe(403);
      expect((await as(request(app).delete(urlFor()), 'studentA')).status).toBe(403);
      expect((await active()).finalPercent).toBe(55);
    });

    it("another school's admin cannot read or clear an override", async () => {
      await put('instructorA', { finalPercent: 55, reason: 'set by teacher' });
      const read = await as(request(app).get(urlFor()), 'adminB');
      expect(read.status).toBe(404);
      expect(read.body.data).toBeUndefined();
      expect((await as(request(app).delete(urlFor()), 'adminB')).status).toBe(404);
      expect((await active()).finalPercent).toBe(55);
    });
  });

  it('the instructor cannot set an override for someone not enrolled in the course', async () => {
    const res = await put('instructorA', { finalPercent: 90 }, 'outsiderA');
    expect(res.status).toBe(404);
    expect(await Override.countDocuments({ course: courseA._id })).toBe(0);
  });

  it('bad ids are rejected with 400', async () => {
    const res = await as(
      request(app).put(`/api/grades/course/not-an-id/students/${users.studentA._id}/grade-override`),
      'instructorA'
    ).send({ finalPercent: 90 });
    expect(res.status).toBe(400);
  });

  it('a missing finalPercent is still rejected with 400 for the instructor', async () => {
    const res = await put('instructorA', { reason: 'no value' });
    expect(res.status).toBe(400);
  });

  it('an unknown course returns 404', async () => {
    const res = await as(
      request(app).get(`/api/grades/course/${'0'.repeat(24)}/students/${users.studentA._id}/grade-override`),
      'instructorA'
    );
    expect(res.status).toBe(404);
  });
});
