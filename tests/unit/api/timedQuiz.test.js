const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../../server');
const User = require('../../../models/user.model');
const Course = require('../../../models/course.model');
const Module = require('../../../models/module.model');
const Assignment = require('../../../models/Assignment');
const Submission = require('../../../models/Submission');
const { waitForMongoConnection } = require('../../helpers');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms-test';
const DAY = 24 * 60 * 60 * 1000;

describe('Timed quizzes', () => {
  const people = {};
  let moduleId;

  const as = (who, method, path, body) =>
    request(app)[method](path).set('Authorization', `Bearer ${people[who].token}`).send(body);

  const makeQuiz = (extra = {}) =>
    Assignment.create({
      title: 'Fractions quiz',
      description: 'Quick check',
      module: moduleId,
      createdBy: people.teacher.id,
      availableFrom: new Date(Date.now() - DAY),
      dueDate: new Date(Date.now() + DAY),
      published: true,
      group: 'Quizzes',
      isGradedQuiz: true,
      isTimedQuiz: true,
      quizTimeLimit: 10,
      totalPoints: 10,
      questions: [
        { id: 'a', type: 'multiple-choice', text: 'Half of 10?', points: 5, options: [{ text: '5', isCorrect: true }, { text: '2', isCorrect: false }] },
        { id: 'b', type: 'matching', text: 'Match', points: 5, leftItems: [{ id: '1', text: 'half' }, { id: '2', text: 'quarter' }], rightItems: [{ id: '1', text: '1/2' }, { id: '2', text: '1/4' }] },
      ],
      ...extra,
    });
  const endedAgo = (quiz, ms) =>
    Submission.updateOne({ assignment: quiz._id }, { $set: { attemptDeadlineAt: new Date(Date.now() - ms) } });

  beforeAll(async () => {
    await waitForMongoConnection(MONGODB_URI);
    for (const role of ['teacher', 'student']) {
      const email = `${role}-timedquiz@test.com`;
      await User.deleteMany({ email });
      const res = await request(app)
        .post('/api/auth/register')
        .send({ firstName: role, lastName: 'Quiz', email, password: 'password123', role });
      people[role] = { token: res.body.token, id: res.body.user.id };
    }
    const course = await Course.create({
      title: 'Timed quiz course',
      description: 'Course for timed quiz tests',
      instructor: people.teacher.id,
      students: [people.student.id],
      published: true,
    });
    const mod = await Module.create({ title: 'Fractions', course: course._id, published: true });
    moduleId = mod._id;
  });

  afterAll(async () => {
    await mongoose.connection.close();
  });

  it('keeps the answers from a student until the quiz is handed in', async () => {
    const quiz = await makeQuiz();
    for (const path of [`/api/assignments/${quiz._id}`, `/api/assignments/module/${moduleId}`]) {
      const res = await as('student', 'get', path);
      expect(res.status).toBe(200);
      expect(res.text).toContain('Half of 10?');
      expect(res.text).not.toContain('isCorrect');
      const shown = [].concat(res.body).find((a) => a._id === String(quiz._id));
      expect(shown.questions[1].rightItems).toEqual([{ text: '1/2' }, { text: '1/4' }]);
    }
    expect((await as('teacher', 'get', `/api/assignments/${quiz._id}`)).text).toContain('isCorrect');

    await as('student', 'post', `/api/assignments/${quiz._id}/quiz/start`);
    expect((await as('student', 'get', `/api/assignments/${quiz._id}`)).text).not.toContain('isCorrect');
    expect((await as('student', 'get', `/api/submissions/student/${quiz._id}`)).text).not.toContain('isCorrect');

    const handIn = await as('student', 'post', '/api/submissions', { assignment: quiz._id, answers: { 0: '5' } });
    expect(handIn.status).toBeLessThan(300);
    expect((await as('student', 'get', `/api/assignments/${quiz._id}`)).text).toContain('isCorrect');
  });

  it('accepts the hand-in sent as the clock reaches zero, and refuses a late one', async () => {
    const quiz = await makeQuiz();
    await as('student', 'post', `/api/assignments/${quiz._id}/quiz/start`);
    await endedAgo(quiz, 2000);
    const res = await as('student', 'post', '/api/submissions', { assignment: quiz._id, answers: { 0: '5' } });
    expect(res.status).toBeLessThan(300);
    const saved = await Submission.findOne({ assignment: quiz._id });
    expect(saved.autoGrade).toBe(5);
    expect(saved.submittedAt).toEqual(saved.attemptDeadlineAt);

    const late = await makeQuiz();
    await as('student', 'post', `/api/assignments/${late._id}/quiz/start`);
    await endedAgo(late, 60000);
    const refused = await as('student', 'post', '/api/submissions', { assignment: late._id, answers: { 0: '5' } });
    expect(refused.status).toBeGreaterThanOrEqual(400);
  });

  it('keeps the clock and the saved answers when a student comes back', async () => {
    const quiz = await makeQuiz();
    const first = await as('student', 'post', `/api/assignments/${quiz._id}/quiz/start`);
    await as('student', 'post', `/api/assignments/${quiz._id}/quiz/heartbeat`, { answers: { 0: '5' } });
    const again = await as('student', 'post', `/api/assignments/${quiz._id}/quiz/start`);
    expect(again.body.data.attemptDeadlineAt).toBe(first.body.data.attemptDeadlineAt);
    const mine = await as('student', 'get', `/api/submissions/student/${quiz._id}`);
    expect(mine.body.attemptStatus).toBe('in_progress');
    expect(mine.body.answers['0']).toBe('5');
  });

  it('hands in and marks the saved answers of a student who never came back', async () => {
    const quiz = await makeQuiz();
    await as('student', 'post', `/api/assignments/${quiz._id}/quiz/start`);
    await as('student', 'post', `/api/assignments/${quiz._id}/quiz/heartbeat`, { answers: { 0: '5' } });
    await endedAgo(quiz, 60000);
    const res = await as('teacher', 'get', `/api/submissions/assignment/${quiz._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ attemptStatus: 'submitted', autoGrade: 5 });
  });
});
