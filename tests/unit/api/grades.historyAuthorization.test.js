/**
 * Gradebook cell history (every past score and who changed it) must be limited
 * to the course's grading staff in its own school, in every COURSE_ACCESS_MODE.
 */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /gradebook-history-authz\.example\.com/i;
const HOST_B = 'gradebook-history-b.test';

describe('Gradebook history authorization', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let Course;
  let History;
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
      email: `${key}@gradebook-history-authz.example.com`,
      ...fields,
    });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    History = require('../../../models/gradebookCellHistory.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Gradebook History Authz/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'GHAUTHB' });

    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'GH School B', code: 'GHAUTHB', parentAccountId: null, institutionMode: 'school' });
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
      title: 'Gradebook History Authz A',
      description: 'A',
      instructor: users.instructorA._id,
      teachingAssistants: [users.taA._id],
      students: [users.studentA._id, users.classmateA._id],
      published: true,
      ...inA,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-01'), subject: 'Math' },
    });

    await History.create({
      course: courseA._id,
      assignment: courseA._id,
      student: users.studentA._id,
      previousGrade: 40,
      newGrade: 95,
      changedBy: users.instructorA._id,
    });

    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterEach(async () => {
    if (previousMode === undefined) delete process.env.COURSE_ACCESS_MODE;
    else process.env.COURSE_ACCESS_MODE = previousMode;
    if (courseA) await History.deleteMany({ course: courseA._id });
  });

  afterAll(async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Gradebook History Authz/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'GHAUTHB' });
  });

  const url = (q = '') => `/api/grades/course/${courseA._id}/gradebook/history${q}`;
  const homeOf = (key) => (/B$/.test(key) ? 'B' : 'A');
  const as = (req, key) => {
    const r = homeOf(key) === 'B' ? req.set('Host', HOST_B) : req.set('Host', 'localhost').query({ account: rootA.code });
    return r.set('Authorization', `Bearer ${tokens[key]}`);
  };
  const get = (key, q) => as(request(app).get(url(q)), key);

  describe.each(['log', 'enforce', 'off'])('COURSE_ACCESS_MODE=%s', (mode) => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = mode;
    });

    it.each(['instructorA', 'taA', 'adminA'])('%s sees the history', async (key) => {
      const res = await get(key, `?studentId=${users.studentA._id}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].newGrade).toBe(95);
    });

    it.each(['studentA', 'classmateA', 'outsiderA', 'otherTeacherA'])(
      'same-school %s is refused with 403 and no rows',
      async (key) => {
        const res = await get(key, `?studentId=${users.studentA._id}`);
        expect(res.status).toBe(403);
        expect(res.body.data).toBeUndefined();
      }
    );

    it.each(['adminB', 'teacherB', 'studentB'])('%s from another school gets 404 and no rows', async (key) => {
      const res = await get(key);
      expect(res.status).toBe(404);
      expect(res.body.data).toBeUndefined();
    });
  });

  it('bad ids are rejected with 400', async () => {
    const res = await get('instructorA', '?studentId=not-an-id');
    expect(res.status).toBe(400);
  });

  it('an unknown course returns 404', async () => {
    const res = await as(request(app).get(`/api/grades/course/${'0'.repeat(24)}/gradebook/history`), 'instructorA');
    expect(res.status).toBe(404);
  });
});
