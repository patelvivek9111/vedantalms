/**
 * A deleted graded discussion must stop counting in every grade the app shows or saves.
 */
const request = require('supertest');
const User = require('../../models/user.model');
const Course = require('../../models/course.model');
const Thread = require('../../models/thread.model');
const CourseEnrollmentGrade = require('../../models/courseEnrollmentGrade.model');
const StudentCourseGradeSnapshot = require('../../models/studentCourseGradeSnapshot.model');
const dashboardGradeSummary = require('../../services/dashboardGradeSummary.service');
const { loadCourseGradeAssignments } = require('../../services/gradeCalculationInputs.service');
const { copyCourseContent } = require('../../services/courseCopy.service');
const { getSemesterFromCourse } = require('../../utils/semesterUtils');
const { run } = require('../../scripts/ops/recalculate-grades-after-deleted-discussions');
const {
  startDiscussionApiMongo,
  stopDiscussionApiMongo,
  createDiscussionApp,
} = require('./discussionApiTestHarness');

const RUN_ID = Date.now();

describe('grades after a graded discussion is deleted', () => {
  let mongoServer;
  let app;
  let teacher;
  let student;
  let courseId;
  let deletedId;

  const as = (user) => ({ Authorization: `Bearer ${user.getSignedJwtToken()}` });
  const savedPercent = async () =>
    (await CourseEnrollmentGrade.findOne({ course: courseId, student: student._id }).lean())?.currentPercent;
  const grade = (title, score) =>
    Thread.create({
      title,
      content: '<p>Say hi</p>',
      course: courseId,
      author: teacher._id,
      isGraded: true,
      totalPoints: 100,
      discussionReleaseMode: 'immediate',
      studentGrades: [{ student: student._id, grade: score, gradedAt: new Date(), gradedBy: teacher._id }],
    });

  beforeAll(async () => {
    ({ mongoServer } = await startDiscussionApiMongo());
    app = createDiscussionApp();
    app.use('/api/grades', require('../../routes/grades.routes'));
    app.use('/api/reports', require('../../routes/reports.routes'));

    const person = (role) =>
      User.create({
        firstName: 'Deleted',
        lastName: role,
        email: `deleted-discussion-${role}-${RUN_ID}@example.com`,
        password: 'password123',
        role,
      });
    teacher = await person('teacher');
    student = await person('student');
    const course = await Course.create({
      title: `Deleted discussion course ${RUN_ID}`,
      description: 'Grades after deleting a discussion',
      instructor: teacher._id,
      students: [student._id],
      published: true,
      operationalStatus: 'active',
      groups: [{ name: 'Discussions', weight: 100 }],
    });
    courseId = course._id;
    await grade('Kept', 90);
    deletedId = (await grade('Deleted', 10))._id;
    await dashboardGradeSummary.recomputeEntireCourse(courseId);
  }, 120_000);

  afterAll(() => stopDiscussionApiMongo(mongoServer));

  it('counts both discussions before the delete', async () => {
    expect(await savedPercent()).toBe(50);
  });

  it('corrects the saved dashboard total when the discussion is deleted', async () => {
    const res = await request(app).delete(`/api/threads/${deletedId}`).set(as(teacher));
    expect(res.status).toBe(200);
    for (let i = 0; i < 50 && (await savedPercent()) !== 90; i += 1) await new Promise((r) => setTimeout(r, 100));
    expect(await savedPercent()).toBe(90);
  });

  it('leaves it out of the gradebook, the student grade pages and the transcript', async () => {
    const columns = await loadCourseGradeAssignments(courseId);
    expect(columns.map((c) => c.title)).toEqual(['Kept']);

    const current = await request(app).get(`/api/grades/student/course/${courseId}`).set(as(student));
    expect(current.body.totalPercent).toBe(90);
    const { term, year } = getSemesterFromCourse(await Course.findById(courseId).lean());
    const transcript = await request(app).get('/api/reports/transcript').query({ term, year }).set(as(student));
    expect(transcript.body.data.courses[0].finalGrade).toBe(90);
  });

  it('does not bring it back in a copy of the course', async () => {
    await copyCourseContent(courseId, { requestedBy: teacher });
    const copy = await Course.findOne({ copyOfCourseId: courseId }).lean();
    const titles = (await Thread.find({ course: copy._id }).lean()).map((t) => t.title);
    expect(titles).toEqual(['Kept']);
  });

  it('finds old wrong totals, and corrects them only with apply', async () => {
    await CourseEnrollmentGrade.updateOne({ course: courseId, student: student._id }, { $set: { currentPercent: 50 } });
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    expect(await run()).toMatchObject({ courses: 1, savedTotals: 1 });
    expect(await savedPercent()).toBe(50);
    await run({ apply: true });
    log.mockRestore();
    expect(await savedPercent()).toBe(90);
  });

  it('lists a fixed transcript grade without changing it', async () => {
    const row = await StudentCourseGradeSnapshot.findOne({ course: courseId, student: student._id }).lean();
    await StudentCourseGradeSnapshot.collection.updateOne({ _id: row._id }, { $set: { finalPercent: 50 } });
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    expect(await run({ apply: true })).toMatchObject({ savedTotals: 0, transcriptGrades: 1 });
    log.mockRestore();
    expect((await StudentCourseGradeSnapshot.findById(row._id).lean()).finalPercent).toBe(50);
  });
});
