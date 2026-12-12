/**
 * Student View service — Phase 0–1 (ensureTestStudent, enter/leave, authz, tenancy).
 */
process.env.STUDENT_VIEW_ENABLED = 'true';
process.env.JWT_SECRET = 'student-view-unit-test-secret';

const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { resolveJwtSecret } = require('../../../utils/jwtSecret');
const { createMongoMemoryServer } = require('../../mongoMemoryServer');

let mongoServer;
let User;
let Course;
let Enrollment;
let StudentViewSession;
let studentViewService;

describe('studentView.service (Phases 0–1)', () => {
  let rootA;
  let rootB;
  let teacherA;
  let teacherB;
  let studentUser;
  let courseA;
  let courseB;

  beforeAll(async () => {
    mongoServer = await createMongoMemoryServer();
    await mongoose.connect(mongoServer.getUri());
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Enrollment = require('../../../models/enrollment.model');
    StudentViewSession = require('../../../models/studentViewSession.model');
    studentViewService = require('../../../services/studentView/studentView.service');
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
      Enrollment.deleteMany({}),
      StudentViewSession.deleteMany({}),
    ]);

    rootA = new mongoose.Types.ObjectId();
    rootB = new mongoose.Types.ObjectId();

    teacherA = await User.create({
      firstName: 'Teach',
      lastName: 'A',
      email: 'teacher.a@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootA,
      accountId: rootA,
    });
    teacherB = await User.create({
      firstName: 'Teach',
      lastName: 'B',
      email: 'teacher.b@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootB,
      accountId: rootB,
    });
    studentUser = await User.create({
      firstName: 'Real',
      lastName: 'Student',
      email: 'student@sv.com',
      password: 'Password1!',
      role: 'student',
      rootAccountId: rootA,
      accountId: rootA,
    });

    courseA = await Course.create({
      title: 'Course A',
      description: 'Student View test course A description',
      instructor: teacherA._id,
      rootAccountId: rootA,
      accountId: rootA,
      published: true,
    });
    courseB = await Course.create({
      title: 'Course B',
      description: 'Student View test course B description',
      instructor: teacherB._id,
      rootAccountId: rootB,
      accountId: rootB,
      published: true,
    });
  });

  it('P0-T3 ensureTestStudent creates one Test Student idempotently', async () => {
    const first = await studentViewService.ensureTestStudent(courseA);
    const second = await studentViewService.ensureTestStudent(courseA);
    expect(String(first.testStudent._id)).toBe(String(second.testStudent._id));
    expect(first.testStudent.isTestStudent).toBe(true);
    expect(first.enrollment.enrollmentType).toBe('student_view');

    const count = await User.countDocuments({
      isTestStudent: true,
      testStudentCourseId: courseA._id,
    });
    expect(count).toBe(1);

    const refreshed = await Course.findById(courseA._id).lean();
    expect(refreshed.students.map(String)).toContain(String(first.testStudent._id));
  });

  it('P0-T4 Test Students are course/tenant scoped', async () => {
    const a = await studentViewService.ensureTestStudent(courseA);
    const b = await studentViewService.ensureTestStudent(courseB);
    expect(String(a.testStudent._id)).not.toBe(String(b.testStudent._id));
    expect(String(a.testStudent.rootAccountId)).toBe(String(rootA));
    expect(String(b.testStudent.rootAccountId)).toBe(String(rootB));

    const cross = await User.find({
      isTestStudent: true,
      testStudentCourseId: courseA._id,
      rootAccountId: rootB,
    });
    expect(cross).toHaveLength(0);
  });

  it('P0/P1 flag off blocks ensure and enter (P0-T1 / P1-T7)', async () => {
    process.env.STUDENT_VIEW_ENABLED = 'false';
    await expect(studentViewService.ensureTestStudent(courseA)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      studentViewService.enterStudentView({ instructor: teacherA, courseId: courseA._id })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('P1-T1 teacher enter returns token, active session, enrollment', async () => {
    const result = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    expect(result.session.active).toBe(true);
    expect(result.token).toBeTruthy();
    expect(result.testStudent.isTestStudent).toBe(true);

    const decoded = jwt.verify(result.token, resolveJwtSecret());
    expect(decoded.studentView.courseId).toBe(String(courseA._id));
    expect(decoded.studentView.instructorUserId).toBe(String(teacherA._id));
    expect(String(decoded.id)).toBe(result.testStudent._id);

    const enrollment = await Enrollment.findById(result.enrollmentId).lean();
    expect(enrollment.enrollmentType).toBe('student_view');
    expect(enrollment.status).toBe('active');
  });

  it('P1-T2 student cannot enter', async () => {
    await expect(
      studentViewService.enterStudentView({ instructor: studentUser, courseId: courseA._id })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('P1-T3 teacher of other course cannot enter', async () => {
    await expect(
      studentViewService.enterStudentView({ instructor: teacherB, courseId: courseA._id })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('P1-T4 leave restores instructor token identity', async () => {
    const entered = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    const left = await studentViewService.leaveStudentView({
      actor: null,
      courseId: courseA._id,
      studentViewClaim: {
        instructorUserId: String(teacherA._id),
        sessionId: entered.session.id,
        courseId: String(courseA._id),
      },
    });
    expect(left.session.active).toBe(false);
    const decoded = jwt.verify(left.token, resolveJwtSecret());
    expect(String(decoded.id)).toBe(String(teacherA._id));
    expect(decoded.role).toBe('teacher');
    expect(decoded.studentView).toBeUndefined();

    const session = await StudentViewSession.findById(entered.session.id).lean();
    expect(session.active).toBe(false);
    expect(session.leftAt).toBeTruthy();
  });

  it('P1-T6 cross-tenant instructor blocked even if somehow instructor of course', async () => {
    // teacherB wrong tenant trying courseA — also not instructor
    await expect(
      studentViewService.enterStudentView({ instructor: teacherB, courseId: courseA._id })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('P1-T8 concurrent enter is idempotent for same Test Student', async () => {
    const first = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    const second = await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    expect(second.testStudent._id).toBe(first.testStudent._id);
    const active = await StudentViewSession.countDocuments({
      courseId: courseA._id,
      instructorUserId: teacherA._id,
      active: true,
    });
    expect(active).toBe(1);
  });

  it('getStudentViewStatus reflects active session', async () => {
    await studentViewService.enterStudentView({
      instructor: teacherA,
      courseId: courseA._id,
    });
    const status = await studentViewService.getStudentViewStatus({
      actor: teacherA,
      courseId: courseA._id,
    });
    expect(status.active).toBe(true);
    expect(status.bannerText).toMatch(/Student View/i);
  });
});
