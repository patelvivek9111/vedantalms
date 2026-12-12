/**
 * Phase 7 — enter/leave smoke (50×) — no session leak / duplicate active sessions.
 */
process.env.STUDENT_VIEW_ENABLED = 'true';
process.env.JWT_SECRET = 'student-view-smoke-secret';

const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { resolveJwtSecret } = require('../../../utils/jwtSecret');
const { createMongoMemoryServer } = require('../../mongoMemoryServer');

describe('Student View enter/leave smoke (Phase 7)', () => {
  let mongoServer;
  let User;
  let Course;
  let StudentViewSession;
  let studentViewService;
  let teacher;
  let course;
  let rootId;

  beforeAll(async () => {
    mongoServer = await createMongoMemoryServer();
    await mongoose.connect(mongoServer.getUri());
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    StudentViewSession = require('../../../models/studentViewSession.model');
    studentViewService = require('../../../services/studentView/studentView.service');

    rootId = new mongoose.Types.ObjectId();
    teacher = await User.create({
      firstName: 'Smoke',
      lastName: 'Teacher',
      email: 'smoke.sv@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootId,
      accountId: rootId,
    });
    course = await Course.create({
      title: 'Smoke Course',
      description: 'Enter leave smoke course description',
      instructor: teacher._id,
      rootAccountId: rootId,
      accountId: rootId,
      published: true,
    });
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  it('enter/leave 50× keeps a single Test Student and no leaked active sessions', async () => {
    process.env.STUDENT_VIEW_ENABLED = 'true';
    let lastTestStudentId = null;

    for (let i = 0; i < 50; i += 1) {
      const entered = await studentViewService.enterStudentView({
        instructor: teacher,
        courseId: course._id,
      });
      lastTestStudentId = String(entered.testStudent._id);
      const decoded = jwt.verify(entered.token, resolveJwtSecret());
      expect(String(decoded.id)).toBe(lastTestStudentId);
      expect(decoded.studentView.sessionId).toBeTruthy();

      const activeDuring = await StudentViewSession.countDocuments({
        courseId: course._id,
        instructorUserId: teacher._id,
        active: true,
      });
      expect(activeDuring).toBe(1);

      await studentViewService.leaveStudentView({
        actor: teacher,
        courseId: course._id,
        studentViewClaim: {
          instructorUserId: String(teacher._id),
          testStudentUserId: lastTestStudentId,
          courseId: String(course._id),
          sessionId: entered.session.id,
        },
      });

      const activeAfter = await StudentViewSession.countDocuments({
        courseId: course._id,
        instructorUserId: teacher._id,
        active: true,
      });
      expect(activeAfter).toBe(0);
    }

    const testStudents = await User.countDocuments({
      isTestStudent: true,
      testStudentCourseId: course._id,
    });
    expect(testStudents).toBe(1);
    expect(lastTestStudentId).toBeTruthy();
  }, 180000);
});
