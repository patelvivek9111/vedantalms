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

  it('keeps the dashboard total right when an offline mark is added and removed', async () => {
    const Total = require('../../../models/courseEnrollmentGrade.model');
    const total = async (want) => {
      for (let i = 0; i < 50; i += 1) {
        const row = await Total.findOne({ student: student._id }).lean();
        if (row && row.currentPercent === want) return row.currentPercent;
        await new Promise((done) => setTimeout(done, 50));
      }
      return (await Total.findOne({ student: student._id }).lean())?.currentPercent;
    };
    await Assignment.updateOne({ _id: assignment._id }, { $set: { isOfflineAssignment: true } });
    const auth = (r) => r.set('Authorization', `Bearer ${tokens.teacher}`);
    const mark = await auth(request(app).post('/api/submissions/manual-grade')).send({ assignmentId: assignment._id, studentId: student._id, grade: 8 });
    expect(mark.status).toBe(200);
    expect(await total(80)).toBe(80);
    expect((await auth(request(app).delete(`/api/submissions/${mark.body._id}`))).status).toBe(200);
    expect(await total(null)).toBe(null);
  });

  it('counts work that fell due without being handed in, once the dashboard is opened', async () => {
    const Total = require('../../../models/courseEnrollmentGrade.model');
    const course = await Course.findOne({ title: 'Submission Delete Course' }).lean();
    await Assignment.updateOne({ _id: assignment._id }, { $set: { dueDate: new Date(Date.now() - 60000) } });
    await Total.create({ course: course._id, student: student._id, currentPercent: 95, computedAt: new Date(Date.now() - 3600000) });
    await Course.updateOne({ _id: course._id }, { $set: { dashboardGradeSummary: { classAverage: 95, studentCount: 1, gradedCount: 1, computedAt: new Date(Date.now() - 3600000) } } });
    await require('../../../services/dashboardGradeSummary.service').scheduleStaleClassAverageRefreshes([course._id]);
    let average = 95;
    for (let i = 0; i < 50 && average === 95; i += 1) {
      await new Promise((done) => setTimeout(done, 50));
      average = (await Course.findById(course._id).lean()).dashboardGradeSummary.classAverage;
    }
    expect(average).toBe(0);
    expect((await Total.findOne({ student: student._id }).lean()).currentPercent).toBe(0);
  });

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
