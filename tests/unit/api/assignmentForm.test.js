const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../../server');
const User = require('../../../models/user.model');
const Course = require('../../../models/course.model');
const Module = require('../../../models/module.model');
const GroupSet = require('../../../models/GroupSet');
const Assignment = require('../../../models/Assignment');
const { waitForMongoConnection } = require('../../helpers');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/lms-test';
const DAY = 24 * 60 * 60 * 1000;

describe('Assignment form and who may use it', () => {
  const people = {};
  let course;
  let mod;
  let groupSet;

  const as = (who, method, path, body) =>
    request(app)[method](path).set('Authorization', `Bearer ${people[who].token}`).send(body);
  const form = (extra = {}) => ({
    title: 'Homework 1',
    description: 'Show your working',
    moduleId: String(mod._id),
    availableFrom: new Date(Date.now() - DAY).toISOString(),
    dueDate: new Date(Date.now() + DAY).toISOString(),
    ...extra,
  });
  const quiz = (questions) => form({ isGradedQuiz: true, questions: JSON.stringify(questions) });

  beforeAll(async () => {
    await waitForMongoConnection(MONGODB_URI);
    for (const [who, role] of [['teacher', 'teacher'], ['other', 'teacher'], ['assistant', 'teacher'], ['student', 'student'], ['classmate', 'student'], ['outsider', 'student']]) {
      const email = `${who}-asgform@test.com`;
      await User.deleteMany({ email });
      const res = await request(app)
        .post('/api/auth/register')
        .send({ firstName: who, lastName: 'Form', email, password: 'password123', role });
      people[who] = { token: res.body.token, id: res.body.user.id };
    }
    course = await Course.create({
      title: 'Form course',
      description: 'Course for assignment form tests',
      instructor: people.teacher.id,
      teachingAssistants: [people.assistant.id],
      students: [people.student.id, people.classmate.id],
      published: true,
      groups: [{ id: 'p', name: 'Projects', weight: 40 }, { id: 'h', name: 'Homework', weight: 60 }],
    });
    mod = await Module.create({ title: 'Fractions', course: course._id, published: true });
    groupSet = await GroupSet.create({ name: 'Teams', course: course._id });
  });

  afterAll(async () => {
    await mongoose.connection.close();
  });

  it('only lets course staff add, change, delete or see figures for work in a course', async () => {
    expect((await as('other', 'post', '/api/assignments', form())).status).toBe(403);
    const teamWork = form({ moduleId: undefined, isGroupAssignment: true, groupSet: String(groupSet._id) });
    expect((await as('other', 'post', '/api/assignments', teamWork)).status).toBe(403);

    const made = await as('teacher', 'post', '/api/assignments', form());
    expect(made.status).toBe(201);
    const path = `/api/assignments/${made.body._id}`;
    expect((await as('other', 'put', path, { title: 'Mine now' })).status).toBe(403);
    expect((await as('other', 'get', `${path}/stats`)).status).toBe(403);
    expect((await as('other', 'delete', path)).status).toBe(403);

    expect((await as('assistant', 'put', path, { title: 'Homework 1, corrected' })).status).toBe(200);
    expect((await as('assistant', 'delete', path)).status).toBe(200);
  });

  it('refuses questions that cannot be answered or marked', async () => {
    const cases = [
      [quiz([]), /at least one question/],
      [form({ questions: JSON.stringify([{ type: 'text', text: ' ', points: 5 }]) }), /no question text/],
      [quiz([{ type: 'multiple-choice', text: 'Half of 10?', points: 5, options: [{ text: '5' }, { text: '2' }] }]), /no correct answer/],
      [quiz([{ type: 'multiple-choice', text: 'Half of 10?', points: 5, options: [{ text: '5', isCorrect: true }] }]), /two options/],
    ];
    for (const [body, message] of cases) {
      const res = await as('teacher', 'post', '/api/assignments', body);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(message);
    }
  });

  it('switches off online-only choices for work done on paper', async () => {
    const res = await as('teacher', 'post', '/api/assignments', form({
      isOfflineAssignment: true, totalPoints: 20, isGradedQuiz: true, isTimedQuiz: true, allowStudentUploads: true, peerReviews: true,
    }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ isOfflineAssignment: true, isTimedQuiz: false, allowStudentUploads: false, peerReviews: false, totalPoints: 20 });
  });

  it('puts group work in its assignment group, and shows it to course members once published', async () => {
    const res = await as('teacher', 'post', '/api/assignments', form({
      moduleId: undefined, isGroupAssignment: true, groupSet: String(groupSet._id), group: 'Projects', totalPoints: 10,
    }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ group: 'Projects', groupId: 'p' });

    const path = `/api/assignments/groupset/${groupSet._id}`;
    expect((await as('outsider', 'get', path)).status).toBe(403);
    expect((await as('student', 'get', path)).body).toHaveLength(0);
    expect((await as('teacher', 'get', path)).body).toHaveLength(1);
    await Assignment.updateOne({ _id: res.body._id }, { published: true });
    expect((await as('student', 'get', path)).body).toHaveLength(1);
  });

  it("lists only the student's own courses as due this week", async () => {
    await Assignment.create({
      title: 'Due now', description: 'x', module: mod._id, createdBy: people.teacher.id, published: true,
      availableFrom: new Date(Date.now() - DAY), dueDate: new Date(),
    });
    expect((await as('student', 'get', '/api/assignments/todo/due')).body.map((a) => a.title)).toContain('Due now');
    expect((await as('outsider', 'get', '/api/assignments/todo/due')).body).toHaveLength(0);
  });

  it('shows the reviewer the answers, and the author the finished review', async () => {
    const work = await Assignment.create({
      title: 'Essay', description: 'x', module: mod._id, createdBy: people.teacher.id, published: true,
      availableFrom: new Date(Date.now() - DAY), dueDate: new Date(Date.now() + DAY),
      peerReviews: true, anonymousPeerReviews: true, totalPoints: 5,
      questions: [{ id: 'a', type: 'text', text: 'Explain halves', points: 5 }],
    });
    for (const who of ['student', 'classmate']) {
      const sent = await as(who, 'post', '/api/submissions', { assignment: work._id, answers: { 0: `Answer from ${who}` } });
      expect([200, 201]).toContain(sent.status);
    }
    const base = `/api/assignments/${work._id}/peer_reviews`;
    const made = await as('teacher', 'post', base, { assessorId: people.classmate.id, userId: people.student.id });
    expect(made.status).toBe(201);
    const review = `${base}/${made.body.data._id}`;

    const seen = await as('classmate', 'get', review);
    expect(seen.body.data.assignment.questions[0].text).toBe('Explain halves');
    expect(JSON.stringify(seen.body.data.allocation.submission.answers)).toContain('Answer from student');

    expect((await as('student', 'get', `${base}/mine`)).body.data.received).toHaveLength(0);
    await as('classmate', 'post', `${review}/comments`, { body: 'Clear, add an example' });
    const [received] = (await as('student', 'get', `${base}/mine`)).body.data.received;
    expect(received.comments[0].body).toBe('Clear, add an example');
    expect(received.reviewer).toBe('A classmate');
    expect(JSON.stringify(received)).not.toContain(people.classmate.id);
  });
});
