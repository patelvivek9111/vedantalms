const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { resetCourseAccessStats } = require('../../../services/courseAccess.service');

const DOMAIN = /upload-access\.example\.com/i;
const UPLOADS = path.join(__dirname, '../../../uploads');

describe('Upload metadata checks (COURSE_ACCESS_MODE)', () => {
  let app;
  let User;
  let Course;
  let Module;
  let Assignment;
  let FileAsset;
  let courseA;
  let courseOther;
  let assignmentOther;
  let tokens;
  const previousMode = process.env.COURSE_ACCESS_MODE;
  let filesBefore;

  const mkUser = (fields) =>
    User.create({ firstName: 'T', lastName: 'U', password: 'Password1!', ...fields });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Module = require('../../../models/module.model');
    Assignment = require('../../../models/Assignment');
    FileAsset = require('../../../models/fileAsset.model');
    if (!fs.existsSync(UPLOADS)) fs.mkdirSync(UPLOADS);
    filesBefore = new Set(fs.readdirSync(UPLOADS));
  });

  beforeEach(async () => {
    clearTenantCache();
    resetCourseAccessStats();
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Upload Access/ });

    const root = await ensureDefaultRootAccount();
    const inRoot = { rootAccountId: root._id, accountId: root._id };
    const teacher = await mkUser({ email: 'teacher@upload-access.example.com', role: 'teacher', ...inRoot });
    const otherTeacher = await mkUser({ email: 'other-teacher@upload-access.example.com', role: 'teacher', ...inRoot });
    const student = await mkUser({ email: 'student@upload-access.example.com', role: 'student', ...inRoot });
    const catalog = { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-01'), subject: 'Math' };

    courseA = await Course.create({
      title: 'Upload Access A', description: 'A', instructor: teacher._id, students: [student._id], published: true, ...inRoot, catalog,
    });
    courseOther = await Course.create({
      title: 'Upload Access Other', description: 'B', instructor: otherTeacher._id, students: [], published: true, ...inRoot, catalog,
    });
    const modOther = await Module.create({ title: 'M', course: courseOther._id, published: true, ...inRoot });
    assignmentOther = await Assignment.create({
      title: 'Other essay', description: 'x', module: modOther._id,
      availableFrom: new Date(Date.now() - 86400000), dueDate: new Date(Date.now() + 86400000),
      createdBy: otherTeacher._id, published: true, totalPoints: 10,
    });

    tokens = { teacher: teacher.getSignedJwtToken(), student: student.getSignedJwtToken() };
  });

  afterEach(() => {
    if (previousMode === undefined) delete process.env.COURSE_ACCESS_MODE;
    else process.env.COURSE_ACCESS_MODE = previousMode;
  });

  afterAll(async () => {
    // Remove the files these tests uploaded.
    fs.readdirSync(UPLOADS)
      .filter((f) => !filesBefore.has(f) && (f.startsWith('files-') || /^[0-9a-f]{24}$/.test(f)))
      .forEach((f) => fs.rmSync(path.join(UPLOADS, f), { force: true, recursive: true }));
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: /Upload Access/ });
  });

  const upload = (token, fields) => {
    let req = request(app).post('/api/upload').set('Authorization', `Bearer ${token}`);
    Object.entries(fields).forEach(([k, v]) => {
      req = req.field(k, String(v));
    });
    return req.attach('files', Buffer.from('%PDF-1.4\n%test\n%%EOF\n'), { filename: 'note.pdf', contentType: 'application/pdf' });
  };

  const uploadsCount = () => fs.readdirSync(UPLOADS).filter((f) => f.startsWith('files-')).length;
  /** A refused file is removed just after the answer is sent. */
  const expectUploadsCount = async (expected) => {
    for (let i = 0; i < 40 && uploadsCount() !== expected; i += 1) await new Promise((r) => setTimeout(r, 50));
    expect(uploadsCount()).toBe(expected);
  };

  describe('enforce mode', () => {
    beforeEach(() => {
      process.env.COURSE_ACCESS_MODE = 'enforce';
    });

    test('an enrolled student can upload to their own course', async () => {
      const res = await upload(tokens.student, { category: 'submission', courseId: courseA._id });
      expect(res.status).toBe(200);
      expect(res.body.files).toHaveLength(1);
    });

    test('a teacher can upload course content to their own course', async () => {
      const res = await upload(tokens.teacher, { category: 'page', courseId: courseA._id });
      expect(res.status).toBe(200);
    });

    test('an upload without a course still works', async () => {
      const res = await upload(tokens.student, { category: 'temporary' });
      expect(res.status).toBe(200);
    });

    test('a student cannot attach a file to a course they are not in, and nothing is kept', async () => {
      const before = uploadsCount();
      const assetsBefore = await FileAsset.countDocuments({ courseId: courseOther._id });
      const res = await upload(tokens.student, { category: 'discussion', courseId: courseOther._id });
      expect(res.status).toBe(403);
      await expectUploadsCount(before);
      expect(await FileAsset.countDocuments({ courseId: courseOther._id })).toBe(assetsBefore);
    });

    test('a teacher cannot attach a file to another teacher\'s assignment', async () => {
      const res = await upload(tokens.teacher, { category: 'assignment', assignmentId: assignmentOther._id });
      expect(res.status).toBe(403);
    });

    test('an assignment from another course is refused', async () => {
      const res = await upload(tokens.teacher, { category: 'assignment', courseId: courseA._id, assignmentId: assignmentOther._id });
      expect(res.status).toBe(400);
    });

    test.each(['profile', 'transcript', 'grade-export', 'system'])('reserved category %s is refused', async (category) => {
      const res = await upload(tokens.student, { category });
      expect(res.status).toBe(400);
    });

    test('chunked upload init applies the same check', async () => {
      const res = await request(app)
        .post('/api/upload/chunk/init')
        .set('Authorization', `Bearer ${tokens.student}`)
        .send({ fileName: 'big.pdf', fileSize: 10, totalChunks: 1, category: 'submission', courseId: String(courseOther._id) });
      expect(res.status).toBe(403);
    });
  });

  test('a malformed courseId is a 400 in any mode', async () => {
    process.env.COURSE_ACCESS_MODE = 'log';
    const res = await upload(tokens.student, { category: 'submission', courseId: 'not-an-id' });
    expect(res.status).toBe(400);
  });

  test('log mode keeps today\'s behavior: the upload goes through', async () => {
    process.env.COURSE_ACCESS_MODE = 'log';
    const res = await upload(tokens.student, { category: 'discussion', courseId: courseOther._id });
    expect(res.status).toBe(200);
    const reserved = await upload(tokens.student, { category: 'profile' });
    expect(reserved.status).toBe(200);
  });
});
