/** The class averages on the assignments tab come from one request for the whole course. */
const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');

describe('GET /api/submissions/course/:courseId/grades', () => {
  const app = require('../../../server');
  const User = require('../../../models/user.model');
  const Course = require('../../../models/course.model');
  const Module = require('../../../models/module.model');
  const Assignment = require('../../../models/Assignment');
  const Submission = require('../../../models/Submission');
  const { getCourseGradebookPage } = require('../../../services/gradebookData.service');
  const DOMAIN = /@course-grades\.example\.com$/;
  const submittedAt = new Date('2026-03-02T10:00:00.000Z');
  let users;
  let course;
  let assignment;
  let elsewhere;

  const person = (key, role) =>
    User.create({ firstName: key, lastName: 'Test', email: `${key}@course-grades.example.com`, password: 'Password1!', role });
  const ask = (who, ids) =>
    request(app)
      .get(`/api/submissions/course/${course._id}/grades`)
      .query({ assignmentIds: ids.join(',') })
      .set('Authorization', `Bearer ${users[who].getSignedJwtToken()}`);
  const clean = async () => {
    await User.deleteMany({ email: DOMAIN });
    await Course.collection.deleteMany({ title: /Course Grades Test/ });
  };

  beforeAll(async () => {
    await waitForMongoConnection();
    await clean();
    users = {
      teacher: await person('teacher', 'teacher'),
      other: await person('other', 'teacher'),
      one: await person('one', 'student'),
      two: await person('two', 'student'),
    };
    const make = async (title, instructor) => {
      const made = await Course.create({
        title,
        description: 'x',
        instructor,
        students: [users.one._id, users.two._id],
        published: true,
        groups: [{ name: 'Assignments', weight: 100 }],
      });
      const unit = await Module.create({ title: 'Unit', course: made._id });
      const work = await Assignment.create({
        title: 'Essay',
        description: 'x',
        module: unit._id,
        createdBy: instructor,
        group: 'Assignments',
        availableFrom: new Date('2026-02-01'),
        dueDate: new Date('2026-03-01'),
        totalPoints: 100,
        published: true,
      });
      return [made, work];
    };
    [course, assignment] = await make('Course Grades Test', users.teacher._id);
    [, elsewhere] = await make('Course Grades Test elsewhere', users.other._id);
    for (const [work, student, grade] of [
      [assignment, users.one, 70],
      [assignment, users.two, 90],
      [elsewhere, users.one, 10],
    ]) {
      await Submission.create({ assignment: work._id, student: student._id, submittedBy: student._id, submittedAt, grade, answers: {} });
    }
  });
  afterAll(clean);

  test('gives the course teacher every mark, and nothing from another course', async () => {
    const res = await ask('teacher', [assignment._id, elsewhere._id, 'not-an-id']);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data)).toEqual([String(assignment._id)]);
    expect(res.body.data[assignment._id].map((row) => row.grade).sort()).toEqual([70, 90]);
  });

  test('refuses students and teachers of other courses', async () => {
    expect((await ask('one', [assignment._id])).status).toBe(403);
    expect((await ask('other', [assignment._id])).status).toBe(403);
  });

  test('the gradebook sends the time of handing in, so late marks need no extra requests', async () => {
    const page = await getCourseGradebookPage(course._id, { page: 1, pageSize: 50 });
    const cell = page.cellMeta[String(users.one._id)][String(assignment._id)];
    expect(new Date(cell.submittedAt)).toEqual(submittedAt);
  });
});
