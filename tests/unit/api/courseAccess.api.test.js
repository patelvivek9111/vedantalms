const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /course-access-api\.example\.com/i;

describe('Course access checks (COURSE_ACCESS_MODE)', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let Course;
  let Module;
  let Page;
  let Announcement;
  let rootA;
  let rootB;
  let courseA;
  let pageA;
  let announcementA;
  let tokens;
  const previousMode = process.env.COURSE_ACCESS_MODE;

  const mkUser = (fields) =>
    User.create({ firstName: 'T', lastName: 'U', password: 'Password1!', ...fields });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Module = require('../../../models/module.model');
    Page = require('../../../models/page.model');
    Announcement = require('../../../models/announcement.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Course Access API/ });
    await AccountDomain.deleteMany({ host: 'course-access-b.test' });
    await Account.deleteMany({ code: 'CAAPIB' });

    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'CA School B', code: 'CAAPIB', parentAccountId: null, institutionMode: 'school' });
    await AccountDomain.create({ rootAccountId: rootB._id, host: 'course-access-b.test', isPrimary: true, verifiedAt: new Date() });

    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    const inB = { rootAccountId: rootB._id, accountId: rootB._id };
    const instructorA = await mkUser({ email: 'instructor-a@course-access-api.example.com', role: 'teacher', ...inA });
    const otherTeacherA = await mkUser({ email: 'other-teacher-a@course-access-api.example.com', role: 'teacher', ...inA });
    const studentA = await mkUser({ email: 'student-a@course-access-api.example.com', role: 'student', ...inA });
    const outsiderStudentA = await mkUser({ email: 'outsider-a@course-access-api.example.com', role: 'student', ...inA });
    const teacherB = await mkUser({ email: 'teacher-b@course-access-api.example.com', role: 'teacher', ...inB });

    courseA = await Course.create({
      title: 'Course Access API A',
      description: 'A',
      instructor: instructorA._id,
      students: [studentA._id],
      published: true,
      ...inA,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-01'), subject: 'Math' },
    });
    const moduleA = await Module.create({ title: 'M1', course: courseA._id, published: true, ...inA });
    pageA = await Page.create({ title: 'P1', module: moduleA._id, content: '<p>hi</p>', published: true, ...inA });
    announcementA = await Announcement.create({ title: 'Hello', body: '<p>Hello</p>', course: courseA._id, author: instructorA._id, ...inA });

    tokens = {
      instructorA: instructorA.getSignedJwtToken(),
      otherTeacherA: otherTeacherA.getSignedJwtToken(),
      studentA: studentA.getSignedJwtToken(),
      outsiderStudentA: outsiderStudentA.getSignedJwtToken(),
      teacherB: teacherB.getSignedJwtToken(),
    };
  });

  afterEach(() => {
    if (previousMode === undefined) delete process.env.COURSE_ACCESS_MODE;
    else process.env.COURSE_ACCESS_MODE = previousMode;
  });

  afterAll(async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Course Access API/ });
    await AccountDomain.deleteMany({ host: 'course-access-b.test' });
    await Account.deleteMany({ code: 'CAAPIB' });
  });

  const asA = (req, token) => req.set('Host', 'localhost').query({ account: rootA.code }).set('Authorization', `Bearer ${token}`);
  const asB = (req, token) => req.set('Host', 'course-access-b.test').set('Authorization', `Bearer ${token}`);

  describe('default (no COURSE_ACCESS_MODE set): reads are blocked', () => {
    beforeEach(() => {
      delete process.env.COURSE_ACCESS_MODE;
    });

    it('a student not on the roster cannot read a page', async () => {
      const res = await asA(request(app).get(`/api/pages/view/${pageA._id}`), tokens.outsiderStudentA);
      expect(res.status).toBe(403);
    });
  });

  describe('log mode: reads unchanged, writes always checked', () => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = 'log';
    });

    // Was "another teacher can still edit an announcement (logged only)". Writes are
    // now checked in every mode (access-audit gaps 9 and 10), so this asserts the fix.
    it('another teacher cannot edit an announcement, even in log mode', async () => {
      const res = await asA(request(app).put(`/api/announcements/${announcementA._id}`), tokens.otherTeacherA).send({ title: 'Edited' });
      expect(res.status).toBe(403);
      expect((await Announcement.collection.findOne({ _id: announcementA._id })).title).toBe('Hello');
    });

    it('a student not on the roster can still read a page (logged only)', async () => {
      const res = await asA(request(app).get(`/api/pages/view/${pageA._id}`), tokens.outsiderStudentA);
      expect(res.status).not.toBe(403);
    });
  });

  describe('enforce mode', () => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = 'enforce';
    });

    it('instructor can edit their announcement', async () => {
      const res = await asA(request(app).put(`/api/announcements/${announcementA._id}`), tokens.instructorA).send({ title: 'Edited' });
      expect(res.status).toBe(200);
    });

    it('another teacher at the same school gets 403 editing or deleting', async () => {
      const put = await asA(request(app).put(`/api/announcements/${announcementA._id}`), tokens.otherTeacherA).send({ title: 'X' });
      expect(put.status).toBe(403);
      const del = await asA(request(app).delete(`/api/announcements/${announcementA._id}`), tokens.otherTeacherA);
      expect(del.status).toBe(403);
      expect(await Announcement.countDocuments({ _id: announcementA._id })).toBe(1);
    });

    it('a teacher at another school gets 404 posting to the course', async () => {
      const res = await asB(request(app).post(`/api/courses/${courseA._id}/announcements`), tokens.teacherB).send({ title: 'x', body: '<p>x</p>' });
      expect(res.status).toBe(404);
    });

    it('enrolled student can read the page and comments; non-enrolled student cannot', async () => {
      const ok = await asA(request(app).get(`/api/pages/view/${pageA._id}`), tokens.studentA);
      expect(ok.status).toBe(200);
      const comments = await asA(request(app).get(`/api/announcements/${announcementA._id}/comments`), tokens.studentA);
      expect(comments.status).toBe(200);

      const denied = await asA(request(app).get(`/api/pages/view/${pageA._id}`), tokens.outsiderStudentA);
      expect(denied.status).toBe(403);
    });

    it('user search is limited to the caller school', async () => {
      const res = await asB(request(app).get('/api/users/search'), tokens.teacherB).query({ email: 'course-access-api' });
      expect(res.status).toBe(200);
      const emails = res.body.data.map((u) => u.email);
      expect(emails).toContain('teacher-b@course-access-api.example.com');
      expect(emails).not.toContain('instructor-a@course-access-api.example.com');
      expect(res.body.data[0].rootAccountId).toBeUndefined();
    });
  });

  it('user search treats regex characters literally', async () => {
    const res = await asA(request(app).get('/api/users/search'), tokens.instructorA).query({ email: '.*' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});
