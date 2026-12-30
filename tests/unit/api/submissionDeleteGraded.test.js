const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /submission-delete\.example\.com/i;

describe('DELETE /api/submissions/:id (graded submissions)', () => {
  let app;
  let User;
  let Course;
  let Module;
  let Assignment;
  let Submission;
  let student;
  let assignment;
  let tokens;

  const mkUser = (fields) =>
    User.create({ firstName: 'T', lastName: 'U', password: 'Password1!', ...fields });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Module = require('../../../models/module.model');
    Assignment = require('../../../models/Assignment');
    Submission = require('../../../models/Submission');
  });

  beforeEach(async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.deleteMany({ title: 'Submission Delete Course' });

    const root = await ensureDefaultRootAccount();
    const inRoot = { rootAccountId: root._id, accountId: root._id };
    const teacher = await mkUser({ email: 'teacher@submission-delete.example.com', role: 'teacher', ...inRoot });
    student = await mkUser({ email: 'student@submission-delete.example.com', role: 'student', ...inRoot });

    const course = await Course.create({
      title: 'Submission Delete Course',
      description: 'x',
      instructor: teacher._id,
      students: [student._id],
      published: true,
      ...inRoot,
      catalog: { startDate: new Date('2026-01-01'), endDate: new Date('2026-06-01'), subject: 'Math' },
    });
    const moduleDoc = await Module.create({ title: 'W1', course: course._id, published: true, ...inRoot });
    assignment = await Assignment.create({
      title: 'Essay',
      description: 'x',
      module: moduleDoc._id,
      availableFrom: new Date(Date.now() - 86400000),
      dueDate: new Date(Date.now() + 86400000),
      createdBy: teacher._id,
      published: true,
      totalPoints: 10,
    });

    tokens = {
      teacher: teacher.getSignedJwtToken(),
      student: student.getSignedJwtToken(),
    };
  });

  const mkSubmission = (fields = {}) =>
    Submission.create({ assignment: assignment._id, student: student._id, submittedBy: student._id, submittedAt: new Date(), submissionText: 'hi', ...fields });

  it('records who marked the work, so the marking list stops counting it', async () => {
    const sub = await mkSubmission();
    const res = await request(app).put(`/api/submissions/${sub._id}`).set('Authorization', `Bearer ${tokens.teacher}`).send({ grade: 8 });
    expect(res.status).toBe(200);
    const saved = await Submission.findById(sub._id).lean();
    expect(saved.gradedBy).toBeTruthy();
    expect(saved.gradedAt).toBeTruthy();
  });

  const del = (id, token) => request(app).delete(`/api/submissions/${id}`).set('Authorization', `Bearer ${token}`);

  it('lets a student delete their own ungraded submission', async () => {
    const sub = await mkSubmission();
    const res = await del(sub._id, tokens.student);
    expect(res.status).toBe(200);
    expect(await Submission.findById(sub._id)).toBeNull();
  });

  it.each([
    ['grade', { grade: 8 }],
    ['finalGrade', { finalGrade: 0 }],
    ['gradedAt', { gradedAt: new Date() }],
    ['released', { gradesReleasedAt: new Date() }],
    ['autoGraded', { autoGraded: true }],
    ['excused', { excused: true }],
  ])('blocks a student from deleting a submission with %s', async (_label, fields) => {
    const sub = await mkSubmission(fields);
    const res = await del(sub._id, tokens.student);
    expect(res.status).toBe(403);
    expect(await Submission.findById(sub._id)).not.toBeNull();
  });

  it('still lets the instructor delete a graded submission', async () => {
    const sub = await mkSubmission({ grade: 8, gradedAt: new Date() });
    const res = await del(sub._id, tokens.teacher);
    expect(res.status).toBe(200);
    expect(await Submission.findById(sub._id)).toBeNull();
  });
});
