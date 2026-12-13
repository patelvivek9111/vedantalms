/**
 * Access-audit gap 3: write routes on a course must be limited to that course's
 * staff (instructor, TAs, same-school admin/registrar roles), in every
 * COURSE_ACCESS_MODE. A same-school teacher who does not teach the course gets
 * 403 and nothing changes; another school's teacher gets 404.
 */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /course-staff-writes\.example\.com/i;
const HOST_B = 'course-staff-b.test';

describe('Course write routes are limited to the course staff', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let Course;
  let Module;
  let Assignment;
  let Rubric;
  let GroupSet;
  let rootA;
  let rootB;
  let course;
  let mod;
  let assignment;
  let rubric;
  let users;
  let tokens;
  const previousMode = process.env.COURSE_ACCESS_MODE;

  const mkUser = (key, fields) =>
    User.create({
      firstName: 'T',
      lastName: key,
      password: 'Password1!',
      email: `${key}@course-staff-writes.example.com`,
      ...fields,
    });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Module = require('../../../models/module.model');
    Assignment = require('../../../models/Assignment');
    Rubric = require('../../../models/rubric.model');
    GroupSet = require('../../../models/GroupSet');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Course Staff Writes/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'CSWB' });

    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'CSW School B', code: 'CSWB', parentAccountId: null, institutionMode: 'school' });
    await AccountDomain.create({ rootAccountId: rootB._id, host: HOST_B, isPrimary: true, verifiedAt: new Date() });

    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    const inB = { rootAccountId: rootB._id, accountId: rootB._id };
    users = {
      instructorA: await mkUser('instructor-a', { role: 'teacher', ...inA }),
      otherTeacherA: await mkUser('other-teacher-a', { role: 'teacher', ...inA }),
      adminA: await mkUser('admin-a', { role: 'admin', ...inA }),
      studentA: await mkUser('student-a', { role: 'student', ...inA }),
      teacherB: await mkUser('teacher-b', { role: 'teacher', ...inB }),
    };

    course = await Course.create({
      title: 'Course Staff Writes A',
      description: 'A',
      instructor: users.instructorA._id,
      students: [],
      enrollmentRequests: [{ student: users.studentA._id, status: 'pending' }],
      published: true,
      ...inA,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-01'), subject: 'Math' },
    });
    mod = await Module.create({ title: 'CSW Module', course: course._id, published: false, ...inA });
    assignment = await Assignment.create({
      title: 'CSW Assignment',
      description: 'x',
      module: mod._id,
      availableFrom: new Date('2026-01-02'),
      dueDate: new Date('2026-05-01'),
      published: false,
      createdBy: users.instructorA._id,
      ...inA,
    });
    rubric = await Rubric.create({
      title: 'CSW Rubric',
      courseId: course._id,
      criteria: [{ id: 'c1', description: 'Quality', points: 4, ratings: [{ id: 'r1', description: 'Good', points: 4 }] }],
      pointsPossible: 4,
      createdBy: users.instructorA._id,
      ...inA,
    });

    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterEach(() => {
    if (previousMode === undefined) delete process.env.COURSE_ACCESS_MODE;
    else process.env.COURSE_ACCESS_MODE = previousMode;
  });

  afterAll(async () => {
    if (course) {
      await Module.collection.deleteMany({ course: course._id });
      await GroupSet.collection.deleteMany({ course: course._id });
      await Rubric.collection.deleteMany({ title: /CSW Rubric/ });
    }
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Course Staff Writes/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'CSWB' });
  });

  const as = (req, key) => {
    const r = /B$/.test(key) ? req.set('Host', HOST_B) : req.set('Host', 'localhost').query({ account: rootA.code });
    return r.set('Authorization', `Bearer ${tokens[key]}`);
  };

  const raw = (Model, id) => Model.collection.findOne({ _id: id });

  // [name, method, path(), body(), unchanged()]
  const cases = () => [
    ['archive course', 'patch', () => `/api/courses/${course._id}/archive`, () => ({}), async () => (await raw(Course, course._id)).operationalStatus !== 'archived'],
    ['restore course', 'patch', () => `/api/courses/${course._id}/restore`, () => ({}), async () => true],
    ['copy course', 'post', () => `/api/courses/${course._id}/copy`, () => ({ targetTitle: 'Course Staff Writes copy' }), async () => (await Course.collection.countDocuments({ title: 'Course Staff Writes copy' })) === 0],
    ['approve enrollment', 'post', () => `/api/courses/${course._id}/enrollment/${users.studentA._id}/approve`, () => ({}), async () => !(await raw(Course, course._id)).students.some((s) => String(s) === String(users.studentA._id))],
    ['deny enrollment', 'post', () => `/api/courses/${course._id}/enrollment/${users.studentA._id}/deny`, () => ({}), async () => (await raw(Course, course._id)).enrollmentRequests.some((r) => r.status === 'pending')],
    ['publish module', 'patch', () => `/api/modules/${mod._id}/publish`, () => ({}), async () => (await raw(Module, mod._id)).published === false],
    ['delete module', 'delete', () => `/api/modules/${mod._id}`, () => ({}), async () => Boolean(await raw(Module, mod._id))],
    ['publish assignment', 'patch', () => `/api/assignments/${assignment._id}/publish`, () => ({}), async () => (await raw(Assignment, assignment._id)).published === false],
    ['lock assignment', 'post', () => `/api/assignments/${assignment._id}/lock`, () => ({}), async () => !(await raw(Assignment, assignment._id)).locked],
    ['unlock assignment', 'post', () => `/api/assignments/${assignment._id}/unlock`, () => ({}), async () => true],
    ['edit course rubric', 'put', () => `/api/rubrics/${rubric._id}`, () => ({ title: 'Changed' }), async () => (await raw(Rubric, rubric._id)).title === 'CSW Rubric'],
    ['delete course rubric', 'delete', () => `/api/rubrics/${rubric._id}`, () => ({}), async () => (await raw(Rubric, rubric._id)).workflowState === 'active'],
    ['copy rubric into the course', 'post', () => `/api/rubrics/${rubric._id}/copy`, () => ({ title: 'CSW Rubric stolen copy' }), async () => (await Rubric.collection.countDocuments({ title: 'CSW Rubric stolen copy' })) === 0],
    ['create group set', 'post', () => '/api/groups/sets', () => ({ name: 'CSW set', courseId: String(course._id) }), async () => (await GroupSet.collection.countDocuments({ course: course._id })) === 0],
    ['link academic structure', 'post', () => `/api/academic-structure/courses/${course._id}/link-structure`, () => ({}), async () => !(await raw(Course, course._id)).courseOfferingId],
  ];

  describe.each(['log', 'enforce', 'off'])('COURSE_ACCESS_MODE=%s', (mode) => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = mode;
    });

    it.each(cases().map((c) => [c[0], c]))('a same-school teacher who does not teach the course cannot %s', async (_n, c) => {
      const [, method, path, body, unchanged] = cases().find((x) => x[0] === c[0]);
      const res = await as(request(app)[method](path()), 'otherTeacherA').send(body());
      expect(res.status).toBe(403);
      expect(await unchanged()).toBe(true);
    });

    it.each(cases().map((c) => [c[0], c]))("another school's teacher cannot %s", async (_n, c) => {
      const [, method, path, body, unchanged] = cases().find((x) => x[0] === c[0]);
      const res = await as(request(app)[method](path()), 'teacherB').send(body());
      expect([403, 404]).toContain(res.status);
      expect(await unchanged()).toBe(true);
    });
  });

  describe('course staff keep working', () => {
    it.each([
      ['instructorA', 'publish module', () => `/api/modules/${mod._id}/publish`, 'patch'],
      ['adminA', 'publish module', () => `/api/modules/${mod._id}/publish`, 'patch'],
      ['instructorA', 'lock assignment', () => `/api/assignments/${assignment._id}/lock`, 'post'],
      ['adminA', 'publish assignment', () => `/api/assignments/${assignment._id}/publish`, 'patch'],
      ['instructorA', 'archive course', () => `/api/courses/${course._id}/archive`, 'patch'],
      ['instructorA', 'approve enrollment', () => `/api/courses/${course._id}/enrollment/${users.studentA._id}/approve`, 'post'],
      ['instructorA', 'edit course rubric', () => `/api/rubrics/${rubric._id}`, 'put'],
      ['instructorA', 'delete module', () => `/api/modules/${mod._id}`, 'delete'],
    ])('%s can %s', async (key, _n, path, method) => {
      const body = method === 'put' ? { title: 'Edited by staff' } : {};
      const res = await as(request(app)[method](path()), key).send(body);
      expect(res.status).toBeLessThan(400);
    });

    it('the instructor can create a group set and copy a rubric', async () => {
      const gs = await as(request(app).post('/api/groups/sets'), 'instructorA').send({ name: 'CSW set', courseId: String(course._id) });
      expect(gs.status).toBeLessThan(400);
      const copy = await as(request(app).post(`/api/rubrics/${rubric._id}/copy`), 'instructorA').send({ title: 'CSW Rubric copy' });
      expect(copy.status).toBeLessThan(400);
    });

    it('a missing record still gets the handler\'s own 404', async () => {
      const res = await as(request(app).patch('/api/modules/64b000000000000000000000/publish'), 'otherTeacherA');
      expect(res.status).toBe(404);
    });
  });
});
