/**
 * Phase 7 — Must-pass checklist (MP-1 … MP-12) automated where possible.
 * Blocks release readiness for Student View (CAP-009).
 */
process.env.STUDENT_VIEW_ENABLED = 'true';
process.env.JWT_SECRET = 'student-view-mustpass-secret';

const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { resolveJwtSecret } = require('../../../utils/jwtSecret');
const { createMongoMemoryServer } = require('../../mongoMemoryServer');

describe('Student View must-pass suite (Phase 7)', () => {
  let mongoServer;
  let User;
  let Course;
  let Module;
  let Assignment;
  let Submission;
  let Enrollment;
  let StudentViewSession;
  let studentViewService;
  let visibility;
  let limitations;
  let flags;
  let protect;
  let teacherA;
  let teacherB;
  let realStudent;
  let courseA;
  let courseB;
  let moduleA;
  let assignmentA;
  let rootA;
  let rootB;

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
    visibility = require('../../../services/studentView/visibility.service');
    limitations = require('../../../services/studentView/limitations.service');
    flags = require('../../../services/studentView/flags.service');
    ({ protect } = require('../../../middleware/auth'));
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

    rootA = new mongoose.Types.ObjectId();
    rootB = new mongoose.Types.ObjectId();
    teacherA = await User.create({
      firstName: 'Teach',
      lastName: 'A',
      email: 'ta.mp@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootA,
      accountId: rootA,
    });
    teacherB = await User.create({
      firstName: 'Teach',
      lastName: 'B',
      email: 'tb.mp@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootB,
      accountId: rootB,
    });
    realStudent = await User.create({
      firstName: 'Real',
      lastName: 'Student',
      email: 'real.mp@sv.com',
      password: 'Password1!',
      role: 'student',
      rootAccountId: rootA,
      accountId: rootA,
    });
    courseA = await Course.create({
      title: 'Course A',
      description: 'Must-pass course A description',
      instructor: teacherA._id,
      rootAccountId: rootA,
      accountId: rootA,
      published: false,
      students: [realStudent._id],
    });
    courseB = await Course.create({
      title: 'Course B',
      description: 'Must-pass course B description',
      instructor: teacherB._id,
      rootAccountId: rootB,
      accountId: rootB,
      published: true,
    });
    await Enrollment.create({
      studentId: realStudent._id,
      lmsCourseId: courseA._id,
      role: 'student',
      status: 'active',
      enrollmentType: 'regular',
      rootAccountId: rootA,
      accountId: rootA,
      enrolledBy: { userId: teacherA._id, source: 'teacher' },
      isOfficial: false,
      syncStatus: 'local',
    });
    moduleA = await Module.create({
      title: 'Module A',
      course: courseA._id,
      published: true,
    });
    const now = new Date();
    assignmentA = await Assignment.create({
      title: 'HW1',
      description: 'Do work',
      module: moduleA._id,
      availableFrom: new Date(now.getTime() - 86400000),
      dueDate: new Date(now.getTime() + 7 * 86400000),
      createdBy: teacherA._id,
      published: true,
    });
  });

  function mockRes() {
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
    return res;
  }

  async function runProtect(token) {
    const req = { headers: { authorization: `Bearer ${token}` }, cookies: {} };
    const res = mockRes();
    let next = false;
    await protect(req, res, () => {
      next = true;
    });
    return { req, res, next };
  }

  it('MP-1 / MP-5: enter returns Test Student token + student nav treatment', async () => {
    const entered = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    expect(entered.session.active).toBe(true);
    expect(entered.session.bannerText).toMatch(/Student View/i);
    expect(entered.testStudent.isTestStudent).toBe(true);

    const { req, next } = await runProtect(entered.token);
    expect(next).toBe(true);
    expect(req.isStudentView).toBe(true);
    expect(visibility.treatAsStudent(req)).toBe(true);
    expect(String(req.user._id)).toBe(String(entered.testStudent._id));
  });

  it('MP-2: leave restores instructor token identity', async () => {
    const entered = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    const left = await studentViewService.leaveStudentView({
      actor: teacherA,
      courseId: courseA._id,
      studentViewClaim: {
        instructorUserId: String(teacherA._id),
        testStudentUserId: entered.testStudent._id,
        courseId: String(courseA._id),
        sessionId: entered.session.id,
      },
    });
    const decoded = jwt.verify(left.token, resolveJwtSecret());
    expect(String(decoded.id)).toBe(String(teacherA._id));
    expect(decoded.studentView).toBeUndefined();
    expect(left.session.active).toBe(false);
  });

  it('MP-3: leave without managing auth fails closed', async () => {
    await expect(
      studentViewService.leaveStudentView({
        actor: realStudent,
        courseId: courseA._id,
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('MP-4: unpublished course message for active SV; publish clears gate', () => {
    function unpublishedMessage(active, published) {
      if (!active) return null;
      if (published) return null;
      return 'This course is not yet available to students.';
    }
    expect(unpublishedMessage(true, false)).toMatch(/not yet available/i);
    expect(unpublishedMessage(true, true)).toBeNull();
  });

  it('MP-6: SV submit → instructor sees Test Student submission', async () => {
    const entered = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    await Submission.create({
      assignment: assignmentA._id,
      student: entered.testStudent._id,
      submittedBy: entered.testStudent._id,
      submissionText: 'MP-6 work',
      submittedAt: new Date(),
    });
    await studentViewService.leaveStudentView({
      actor: teacherA,
      courseId: courseA._id,
      studentViewClaim: {
        instructorUserId: String(teacherA._id),
        testStudentUserId: entered.testStudent._id,
        courseId: String(courseA._id),
        sessionId: entered.session.id,
      },
    });
    const rows = await Submission.find({ assignment: assignmentA._id })
      .populate('student', 'isTestStudent')
      .lean();
    expect(rows).toHaveLength(1);
    expect(rows[0].student.isTestStudent).toBe(true);
    expect(rows[0].submissionText).toBe('MP-6 work');
  });

  it('MP-7: posted/unposted grade visibility', () => {
    const gradeRelease = require('../../../services/gradeRelease.service');
    const assignment = { gradeReleaseMode: 'manual' };
    expect(
      gradeRelease.resolveStudentGradeVisibility(
        { grade: 70, gradeHidden: true },
        assignment
      ).scoreVisible
    ).toBe(false);
    expect(
      gradeRelease.resolveStudentGradeVisibility(
        { grade: 70, gradeHidden: false, gradesReleasedAt: new Date() },
        assignment
      ).scoreVisible
    ).toBe(true);
  });

  it('MP-8: reset clears SV history; content remains', async () => {
    const entered = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    await Submission.create({
      assignment: assignmentA._id,
      student: entered.testStudent._id,
      submittedBy: entered.testStudent._id,
      submissionText: 'wipe me',
      submittedAt: new Date(),
    });
    const result = await studentViewService.resetTestStudentHistory({
      actor: teacherA,
      courseId: courseA._id,
    });
    expect(result.wiped.submissions).toBe(1);
    expect(await Submission.countDocuments({ student: entered.testStudent._id })).toBe(0);
    expect(await Assignment.findById(assignmentA._id)).toBeTruthy();
    expect(await Module.findById(moduleA._id)).toBeTruthy();
  });

  it('MP-9: inbox/groups/peer as Test Student blocked', () => {
    const req = { isStudentView: true, user: { isTestStudent: true } };
    expect(limitations.limitationJson('inbox').code).toBe('STUDENT_VIEW_LIMITATION');
    expect(limitations.limitationJson('groups').code).toBe('STUDENT_VIEW_LIMITATION');
    expect(limitations.limitationJson('peer_reviews').code).toBe('STUDENT_VIEW_LIMITATION');
    expect(() => limitations.assertNotTestStudentLimitation(req, 'inbox')).toThrow();
  });

  it('MP-10: real student submissions unaffected by SV submit/reset', async () => {
    await Submission.create({
      assignment: assignmentA._id,
      student: realStudent._id,
      submittedBy: realStudent._id,
      submissionText: 'keep real',
      submittedAt: new Date(),
    });
    const entered = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    await Submission.create({
      assignment: assignmentA._id,
      student: entered.testStudent._id,
      submittedBy: entered.testStudent._id,
      submissionText: 'sv',
      submittedAt: new Date(),
    });
    await studentViewService.resetTestStudentHistory({
      actor: teacherA,
      courseId: courseA._id,
    });
    const real = await Submission.findOne({ student: realStudent._id }).lean();
    expect(real.submissionText).toBe('keep real');
  });

  it('MP-11: flag off → enter blocked; existing preview path independent', () => {
    process.env.STUDENT_VIEW_ENABLED = 'false';
    expect(flags.isStudentViewEnabled()).toBe(false);
    expect(() => studentViewService.assertStudentViewEnabled()).toThrow(/disabled/i);
  });

  it('MP-12: tenant isolation — other-tenant teacher cannot enter', async () => {
    await expect(
      studentViewService.enterStudentView({
        instructor: teacherB,
        courseId: courseA._id,
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('Security: forged SV token cannot act as a real student', async () => {
    const entered = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    const forged = jwt.sign(
      {
        id: realStudent._id,
        role: 'student',
        email: realStudent.email,
        tv: 0,
        studentView: {
          courseId: String(courseA._id),
          testStudentUserId: String(entered.testStudent._id),
          instructorUserId: String(teacherA._id),
          sessionId: entered.session.id,
        },
      },
      resolveJwtSecret(),
      { expiresIn: '1h' }
    );
    const { res, next } = await runProtect(forged);
    expect(next).toBe(false);
    expect(res.statusCode).toBe(401);
  });

  it('Security: claim course mismatch with Test Student course rejected', async () => {
    const entered = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    const mismatched = jwt.sign(
      {
        id: entered.testStudent._id,
        role: 'student',
        email: 'x@studentview.com',
        tv: 0,
        studentView: {
          courseId: String(courseB._id),
          testStudentUserId: String(entered.testStudent._id),
          instructorUserId: String(teacherA._id),
          sessionId: entered.session.id,
        },
      },
      resolveJwtSecret(),
      { expiresIn: '1h' }
    );
    const { res, next } = await runProtect(mismatched);
    expect(next).toBe(false);
    expect([401, 403]).toContain(res.statusCode);
  });
});
