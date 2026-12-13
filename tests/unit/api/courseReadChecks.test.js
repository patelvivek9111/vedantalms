/**
 * Access-audit gaps 6 and 11: course content reads check course membership.
 * The member/staff read checks follow COURSE_ACCESS_MODE (log only records,
 * enforce refuses), so enforce mode can be tested on staging first. Grade
 * lifecycle records are limited to course staff in every mode.
 */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /course-read-checks\.example\.com/i;

describe('Course content read checks', () => {
  let app;
  let User;
  let Course;
  let Module;
  let rootA;
  let course;
  let mod;
  let users;
  let tokens;
  const previousMode = process.env.COURSE_ACCESS_MODE;

  const mkUser = (key, fields) =>
    User.create({ firstName: 'T', lastName: key, password: 'Password1!', email: `${key}@course-read-checks.example.com`, ...fields });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Module = require('../../../models/module.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Course Read Checks/ });
    rootA = await ensureDefaultRootAccount();
    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    users = {
      instructor: await mkUser('instructor', { role: 'teacher', ...inA }),
      otherTeacher: await mkUser('other-teacher', { role: 'teacher', ...inA }),
      student: await mkUser('student', { role: 'student', ...inA }),
      outsider: await mkUser('outsider', { role: 'student', ...inA }),
      admin: await mkUser('admin', { role: 'admin', ...inA }),
    };
    course = await Course.create({
      title: 'Course Read Checks A',
      description: 'A',
      instructor: users.instructor._id,
      students: [users.student._id],
      published: true,
      ...inA,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2027-06-01'), subject: 'Math' },
    });
    mod = await Module.create({ title: 'CRC Module', course: course._id, published: true, ...inA });
    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterEach(() => {
    if (previousMode === undefined) delete process.env.COURSE_ACCESS_MODE;
    else process.env.COURSE_ACCESS_MODE = previousMode;
  });

  afterAll(async () => {
    if (course) await Module.collection.deleteMany({ course: course._id });
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Course Read Checks/ });
  });

  const get = (path, key) =>
    request(app).get(path).set('Host', 'localhost').query({ account: rootA.code }).set('Authorization', `Bearer ${tokens[key]}`);

  const memberReads = () => [
    `/api/courses/${course._id}`,
    `/api/courses/${course._id}/modules`,
    `/api/modules/view/${mod._id}`,
    `/api/modules/${course._id}`,
    `/api/pages/${mod._id}`,
    `/api/pages/course/${course._id}`,
    `/api/assignments/module/${mod._id}`,
    `/api/assignments/course/${course._id}/module-assignments`,
    `/api/assignments/course/${course._id}/group-assignments`,
    `/api/grading-policy/course/${course._id}`,
    `/api/grading-policy/course/${course._id}/effective`,
  ];
  const staffReads = () => [
    `/api/courses/${course._id}/attendance`,
    `/api/courses/${course._id}/attendance/stats`,
    `/api/courses/${course._id}/attendance/percentages`,
  ];
  const lifecycleReads = () => [
    `/api/grades/course/${course._id}/lifecycle`,
    `/api/grades/course/${course._id}/amendments`,
    `/api/grades/course/${course._id}/audit`,
    `/api/grades/course/${course._id}/provenance`,
    `/api/grades/course/${course._id}/audit-timeline`,
  ];
  const idx = (n) => [...Array(n).keys()];

  describe('COURSE_ACCESS_MODE=enforce', () => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = 'enforce';
    });

    it.each(idx(11))('course content read #%i refuses people not on the course', async (i) => {
      const path = memberReads()[i];
      expect((await get(path, 'outsider')).status).toBe(403);
      expect((await get(path, 'otherTeacher')).status).toBe(403);
    });

    it.each(idx(11))('course content read #%i still works for the course', async (i) => {
      const path = memberReads()[i];
      for (const key of ['instructor', 'student', 'admin']) {
        const res = await get(path, key);
        expect(res.status).not.toBe(403);
        expect(res.status).toBeLessThan(500);
      }
    });

    it.each(idx(3))('attendance read #%i is for course staff only', async (i) => {
      const path = staffReads()[i];
      expect((await get(path, 'otherTeacher')).status).toBe(403);
      expect((await get(path, 'instructor')).status).not.toBe(403);
    });
  });

  describe('COURSE_ACCESS_MODE=log (production today)', () => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = 'log';
    });

    it('course content reads are only logged, not refused', async () => {
      const refused = [];
      // /courses/:id/modules already refused non-members in its handler before this change.
      for (const path of memberReads().filter((x) => !x.endsWith(`/courses/${course._id}/modules`))) {
        const res = await get(path, 'outsider');
        if (res.status === 403) refused.push(`${path} ${res.body?.message}`);
      }
      expect(refused).toEqual([]);
    });
  });

  describe.each(['log', 'enforce', 'off'])('grade lifecycle records, COURSE_ACCESS_MODE=%s', (mode) => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = mode;
    });

    it.each(idx(5))('lifecycle read #%i refuses a teacher who does not teach the course', async (i) => {
      const path = lifecycleReads()[i];
      expect((await get(path, 'otherTeacher')).status).toBe(403);
      expect((await get(path, 'instructor')).status).not.toBe(403);
    });
  });
});
