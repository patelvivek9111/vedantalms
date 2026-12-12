/**
 * Phase 4 — SV write path: submit as Test Student, grading visibility, analytics exclude.
 */
process.env.STUDENT_VIEW_ENABLED = 'true';
process.env.JWT_SECRET = 'student-view-write-unit-secret';

const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { createMongoMemoryServer } = require('../../mongoMemoryServer');

describe('Student View write path (Phase 4)', () => {
  let mongoServer;
  let User;
  let Course;
  let Module;
  let Assignment;
  let Submission;
  let Enrollment;
  let StudentViewSession;
  let studentViewService;
  let rosterRead;
  let teacher;
  let realStudent;
  let course;
  let moduleDoc;
  let assignment;
  let rootId;

  beforeAll(async () => {
    mongoServer = await createMongoMemoryServer();
    await mongoose.connect(mongoServer.getUri());
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Module = require('../../../models/module.model');
    Assignment = require('../../../models/Assignment');
    Submission = require('../../../models/Submission');
    Enrollment = require('../../../models/enrollment.model');
    StudentViewSession = require('../../../models/studentViewSession.model');
    studentViewService = require('../../../services/studentView/studentView.service');
    rosterRead = require('../../../services/registrar/rosterRead.service');
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    process.env.STUDENT_VIEW_ENABLED = 'true';
    await Promise.all([
      User.deleteMany({}),
      Course.deleteMany({}),
      Module.deleteMany({}),
      Assignment.deleteMany({}),
      Submission.deleteMany({}),
      Enrollment.deleteMany({}),
      StudentViewSession.deleteMany({}),
    ]);

    rootId = new mongoose.Types.ObjectId();
    teacher = await User.create({
      firstName: 'Teach',
      lastName: 'Er',
      email: 'teacher.write@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootId,
      accountId: rootId,
    });
    realStudent = await User.create({
      firstName: 'Real',
      lastName: 'Student',
      email: 'real.write@sv.com',
      password: 'Password1!',
      role: 'student',
      rootAccountId: rootId,
      accountId: rootId,
    });
    course = await Course.create({
      title: 'Write Path Course',
      description: 'Phase 4 write path course description',
      instructor: teacher._id,
      rootAccountId: rootId,
      accountId: rootId,
      published: true,
      students: [realStudent._id],
    });
    await Enrollment.create({
      studentId: realStudent._id,
      lmsCourseId: course._id,
      role: 'student',
      status: 'active',
      enrollmentType: 'regular',
      rootAccountId: rootId,
      accountId: rootId,
      enrolledBy: { userId: teacher._id, source: 'teacher' },
      isOfficial: false,
      syncStatus: 'local',
    });
    moduleDoc = await Module.create({
      title: 'Module 1',
      course: course._id,
      published: true,
    });
    const now = new Date();
    assignment = await Assignment.create({
      title: 'Essay',
      description: 'Write something',
      module: moduleDoc._id,
      availableFrom: new Date(now.getTime() - 86400000),
      dueDate: new Date(now.getTime() + 86400000 * 7),
      createdBy: teacher._id,
      published: true,
    });
  });

  async function enterSv() {
    return studentViewService.enterStudentView({
      instructor: teacher,
      courseId: course._id,
    });
  }

  it('P4-T1: SV text submit creates Submission for Test Student only', async () => {
    const entered = await enterSv();
    const testStudentId = entered.testStudent._id;

    const sub = await Submission.create({
      assignment: assignment._id,
      student: testStudentId,
      submittedBy: testStudentId,
      submissionText: 'Hello from Student View',
      submittedAt: new Date(),
      answers: {},
    });

    expect(String(sub.student)).toBe(String(testStudentId));
    expect(String(sub.submittedBy)).toBe(String(testStudentId));

    const all = await Submission.find({ assignment: assignment._id });
    expect(all).toHaveLength(1);
    expect(String(all[0].student)).toBe(String(testStudentId));
    expect(String(all[0].student)).not.toBe(String(realStudent._id));
  });

  it('P4-T2: after Leave, teacher grading list includes Test Student submission', async () => {
    const entered = await enterSv();
    const testStudentId = entered.testStudent._id;
    await Submission.create({
      assignment: assignment._id,
      student: testStudentId,
      submittedBy: testStudentId,
      submissionText: 'SV work',
      submittedAt: new Date(),
    });

    await studentViewService.leaveStudentView({
      actor: teacher,
      courseId: course._id,
      studentViewClaim: {
        instructorUserId: String(teacher._id),
        sessionId: entered.session.id,
        courseId: String(course._id),
        testStudentUserId: testStudentId,
      },
    });

    const rows = await Submission.find({ assignment: assignment._id })
      .populate('student', 'firstName lastName isTestStudent')
      .lean();
    expect(rows).toHaveLength(1);
    expect(rows[0].student.isTestStudent).toBe(true);
    expect(rows[0].submissionText).toBe('SV work');
  });

  it('P4-T3 / P4-T7: real student submissions unaffected alongside Test Student', async () => {
    const entered = await enterSv();
    await Submission.create({
      assignment: assignment._id,
      student: entered.testStudent._id,
      submittedBy: entered.testStudent._id,
      submissionText: 'SV',
      submittedAt: new Date(),
    });
    await Submission.create({
      assignment: assignment._id,
      student: realStudent._id,
      submittedBy: realStudent._id,
      submissionText: 'Real student work',
      submittedAt: new Date(),
    });

    const realRow = await Submission.findOne({
      assignment: assignment._id,
      student: realStudent._id,
    }).lean();
    expect(realRow.submissionText).toBe('Real student work');

    const {
      excludeTestStudentSubmissions,
    } = require('../../../services/studentView/testStudentFilter.service');
    const populated = await Submission.find({ assignment: assignment._id })
      .populate('student', 'isTestStudent')
      .lean();
    const analytics = excludeTestStudentSubmissions(populated);
    expect(analytics).toHaveLength(1);
    expect(String(analytics[0].student._id)).toBe(String(realStudent._id));
  });

  it('P4-T4: getAssignmentStats excludes Test Student scores', async () => {
    const entered = await enterSv();
    await Submission.create({
      assignment: assignment._id,
      student: entered.testStudent._id,
      submittedBy: entered.testStudent._id,
      submissionText: 'SV',
      submittedAt: new Date(),
      grade: 100,
    });
    await Submission.create({
      assignment: assignment._id,
      student: realStudent._id,
      submittedBy: realStudent._id,
      submissionText: 'Real',
      submittedAt: new Date(),
      grade: 50,
    });

    const assignmentController = require('../../../controllers/assignment.controller');
    const req = { params: { id: String(assignment._id) }, user: teacher };
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await assignmentController.getAssignmentStats(req, res);
    expect(res.body.success).toBe(true);
    expect(res.body.stats.totalStudents).toBe(1);
    expect(res.body.stats.averageGrade).toBe(50);
  });

  it('P4-T5: quiz-style submission as Test Student uses Test Student id', async () => {
    const entered = await enterSv();
    const quiz = await Assignment.create({
      title: 'Timed Quiz',
      description: 'Quiz desc',
      module: moduleDoc._id,
      availableFrom: new Date(Date.now() - 86400000),
      dueDate: new Date(Date.now() + 86400000),
      createdBy: teacher._id,
      published: true,
      isTimedQuiz: true,
      isGradedQuiz: true,
      quizTimeLimit: 30,
      questions: [{ id: 'q1', type: 'text', text: 'Q?', points: 1 }],
    });

    const attempt = await Submission.create({
      assignment: quiz._id,
      student: entered.testStudent._id,
      submittedBy: entered.testStudent._id,
      answers: { 0: 'answer' },
      submittedAt: new Date(),
      attemptStatus: 'submitted',
      timeSpent: 12,
    });

    expect(String(attempt.student)).toBe(String(entered.testStudent._id));
    expect(attempt.answers).toBeTruthy();
  });

  it('P4-T6: cannot use Student View token when flag off', async () => {
    const entered = await enterSv();
    process.env.STUDENT_VIEW_ENABLED = 'false';
    const { protect } = require('../../../middleware/auth');
    const token = entered.token;
    const req = {
      headers: { authorization: `Bearer ${token}` },
      cookies: {},
    };
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    let nextCalled = false;
    await protect(req, res, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('People roster includes labeled Test Student at end; analytics roster excludes', async () => {
    await enterSv();
    const people = await rosterRead.listActiveStudents(course._id, {
      rootAccountId: rootId,
      includeTestStudents: true,
    });
    expect(people.some((s) => s.isTestStudent)).toBe(true);
    expect(people[people.length - 1].isTestStudent).toBe(true);

    const analyticsIds = await rosterRead.listActiveStudentIds(course._id, {
      rootAccountId: rootId,
      includeTestStudents: false,
    });
    const peopleIds = people.map((p) => String(p._id));
    const testId = String(people.find((p) => p.isTestStudent)._id);
    expect(analyticsIds.map(String)).not.toContain(testId);
    expect(peopleIds).toContain(testId);
  });
});
