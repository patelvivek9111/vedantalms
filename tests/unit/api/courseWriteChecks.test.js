/**
 * Access-audit gaps 9 and 10: course checks on writes apply in every
 * COURSE_ACCESS_MODE. A teacher who doesn't teach the course cannot delete its
 * submissions, a student who isn't on the roster cannot comment on its
 * announcements, and another school is refused, in log mode too.
 */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /course-write-checks\.example\.com/i;
const HOST_B = 'course-write-checks-b.test';

describe('Course write checks in every mode', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let Course;
  let Module;
  let Page;
  let Announcement;
  let Assignment;
  let Submission;
  let rootA;
  let rootB;
  let course;
  let page;
  let ann;
  let submission;
  let users;
  let tokens;
  const previousMode = process.env.COURSE_ACCESS_MODE;

  const mkUser = (key, fields) =>
    User.create({ firstName: 'T', lastName: key, password: 'Password1!', email: `${key}@course-write-checks.example.com`, ...fields });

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
    Assignment = require('../../../models/Assignment');
    Submission = require('../../../models/Submission');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Course Write Checks/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'CWCB' });
    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({ name: 'CWC School B', code: 'CWCB', parentAccountId: null, institutionMode: 'school' });
    await AccountDomain.create({ rootAccountId: rootB._id, host: HOST_B, isPrimary: true, verifiedAt: new Date() });
    const inA = { rootAccountId: rootA._id, accountId: rootA._id };
    const inB = { rootAccountId: rootB._id, accountId: rootB._id };
    users = {
      instructorA: await mkUser('instructor-a', { role: 'teacher', ...inA }),
      otherTeacherA: await mkUser('other-teacher-a', { role: 'teacher', ...inA }),
      studentA: await mkUser('student-a', { role: 'student', ...inA }),
      outsiderA: await mkUser('outsider-a', { role: 'student', ...inA }),
      adminB: await mkUser('admin-b', { role: 'admin', ...inB }),
    };
    course = await Course.create({
      title: 'Course Write Checks A',
      description: 'A',
      instructor: users.instructorA._id,
      students: [users.studentA._id],
      published: true,
      ...inA,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2027-06-01'), subject: 'Math' },
    });
    const mod = await Module.create({ title: 'CWC Module', course: course._id, published: true, ...inA });
    page = await Page.create({ title: 'CWC Page', module: mod._id, content: '<p>x</p>', published: true, ...inA });
    ann = await Announcement.create({
      title: 'CWC Hello',
      body: '<p>Hello</p>',
      course: course._id,
      author: users.instructorA._id,
      comments: [{ author: users.studentA._id, text: 'first', replies: [], likes: [] }],
      ...inA,
    });
    const asg = await Assignment.create({
      title: 'CWC Essay',
      description: 'x',
      module: mod._id,
      availableFrom: new Date(Date.now() - 86400000),
      dueDate: new Date(Date.now() + 86400000),
      createdBy: users.instructorA._id,
      published: true,
      totalPoints: 10,
      ...inA,
    });
    submission = await Submission.create({ assignment: asg._id, student: users.studentA._id, submittedBy: users.studentA._id, submissionText: 'mine', ...inA });
    tokens = Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.getSignedJwtToken()]));
  });

  afterEach(() => {
    if (previousMode === undefined) delete process.env.COURSE_ACCESS_MODE;
    else process.env.COURSE_ACCESS_MODE = previousMode;
  });

  afterAll(async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Course Write Checks/ });
    await AccountDomain.deleteMany({ host: HOST_B });
    await Account.deleteMany({ code: 'CWCB' });
  });

  const as = (req, key) => {
    const r = /B$/.test(key) ? req.set('Host', HOST_B) : req.set('Host', 'localhost').query({ account: rootA.code });
    return r.set('Authorization', `Bearer ${tokens[key]}`);
  };
  const annDoc = () => Announcement.collection.findOne({ _id: ann._id });
  const commentId = () => String(ann.comments[0]._id);

  // [who, name, method, path(), body, expected statuses, unchanged()]
  const cases = () => [
    ['otherTeacherA', 'delete a submission', 'delete', () => `/api/submissions/${submission._id}`, {}, [403], async () => Boolean(await Submission.collection.findOne({ _id: submission._id }))],
    ['outsiderA', 'comment on an announcement', 'post', () => `/api/announcements/${ann._id}/comments`, { text: 'hi' }, [403], async () => (await annDoc()).comments.length === 1],
    ['outsiderA', 'reply to a comment', 'post', () => `/api/announcements/${ann._id}/comments/${commentId()}/reply`, { text: 'hi' }, [403], async () => (await annDoc()).comments[0].replies.length === 0],
    ['outsiderA', 'like a comment', 'post', () => `/api/announcements/${ann._id}/comments/${commentId()}/like`, {}, [403], async () => (await annDoc()).comments[0].likes.length === 0],
    ['otherTeacherA', 'post an announcement', 'post', () => `/api/courses/${course._id}/announcements`, { title: 'x', body: '<p>x</p>' }, [403], async () => (await Announcement.collection.countDocuments({ course: course._id })) === 1],
    ['otherTeacherA', 'edit an announcement', 'put', () => `/api/announcements/${ann._id}`, { title: 'Edited' }, [403], async () => (await annDoc()).title === 'CWC Hello'],
    ['otherTeacherA', 'delete an announcement', 'delete', () => `/api/announcements/${ann._id}`, {}, [403], async () => Boolean(await annDoc())],
    ['adminB', 'edit a page', 'put', () => `/api/pages/${page._id}`, { title: 'Hacked' }, [403, 404], async () => (await Page.collection.findOne({ _id: page._id })).title === 'CWC Page'],
    ['adminB', 'delete a page', 'delete', () => `/api/pages/${page._id}`, {}, [403, 404], async () => Boolean(await Page.collection.findOne({ _id: page._id }))],
  ];

  describe.each(['log', 'enforce', 'off'])('COURSE_ACCESS_MODE=%s', (mode) => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = mode;
    });

    it.each(cases().map((c) => [c[0], c[1]]))('%s cannot %s', async (who, name) => {
      const [, , method, path, body, statuses, unchanged] = cases().find((c) => c[0] === who && c[1] === name);
      const res = await as(request(app)[method](path()), who).send(body);
      expect(statuses).toContain(res.status);
      expect(await unchanged()).toBe(true);
    });

    it('an enrolled student can still comment, reply and like', async () => {
      expect((await as(request(app).post(`/api/announcements/${ann._id}/comments`), 'studentA').send({ text: 'ok' })).status).toBe(201);
      expect((await as(request(app).post(`/api/announcements/${ann._id}/comments/${commentId()}/reply`), 'studentA').send({ text: 'ok' })).status).toBe(201);
      expect((await as(request(app).post(`/api/announcements/${ann._id}/comments/${commentId()}/like`), 'studentA')).status).toBe(200);
    });

    it('the instructor can still delete a submission and edit the announcement', async () => {
      expect((await as(request(app).put(`/api/announcements/${ann._id}`), 'instructorA').send({ title: 'Edited' })).status).toBe(200);
      expect((await as(request(app).delete(`/api/submissions/${submission._id}`), 'instructorA')).status).toBeLessThan(400);
    });

    it('a student can still withdraw their own ungraded submission', async () => {
      expect((await as(request(app).delete(`/api/submissions/${submission._id}`), 'studentA')).status).toBeLessThan(400);
    });
  });
});
