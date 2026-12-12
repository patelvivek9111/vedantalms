/**
 * Auth middleware Student View claim resolution (Phase 1).
 */
process.env.STUDENT_VIEW_ENABLED = 'true';
process.env.JWT_SECRET = 'student-view-auth-unit-secret';

const jwt = require('jsonwebtoken');
const { resolveJwtSecret } = require('../../../utils/jwtSecret');
const mongoose = require('mongoose');
const { createMongoMemoryServer } = require('../../mongoMemoryServer');

describe('auth.protect studentView claim', () => {
  let mongoServer;
  let User;
  let StudentViewSession;
  let protect;
  let instructor;
  let testStudent;
  let session;
  let courseId;
  let rootId;

  beforeAll(async () => {
    mongoServer = await createMongoMemoryServer();
    await mongoose.connect(mongoServer.getUri());
    User = require('../../../models/user.model');
    StudentViewSession = require('../../../models/studentViewSession.model');
    ({ protect } = require('../../../middleware/auth'));
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    process.env.STUDENT_VIEW_ENABLED = 'true';
    await Promise.all([User.deleteMany({}), StudentViewSession.deleteMany({})]);
    rootId = new mongoose.Types.ObjectId();
    courseId = new mongoose.Types.ObjectId();
    instructor = await User.create({
      firstName: 'Inst',
      lastName: 'Ructor',
      email: 'inst@svauth.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootId,
      accountId: rootId,
    });
    testStudent = await User.create({
      firstName: 'Test',
      lastName: 'Student',
      email: 'sv.auth@studentview.com',
      password: 'Password1!',
      role: 'student',
      isTestStudent: true,
      testStudentCourseId: courseId,
      rootAccountId: rootId,
      accountId: rootId,
    });
    session = await StudentViewSession.create({
      courseId,
      instructorUserId: instructor._id,
      testStudentUserId: testStudent._id,
      active: true,
      rootAccountId: rootId,
      accountId: rootId,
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

  it('resolves Test Student as req.user and stamps instructor when session active', async () => {
    const token = jwt.sign(
      {
        id: testStudent._id,
        role: 'student',
        email: testStudent.email,
        tv: 0,
        studentView: {
          courseId: String(courseId),
          testStudentUserId: String(testStudent._id),
          instructorUserId: String(instructor._id),
          sessionId: String(session._id),
        },
      },
      resolveJwtSecret(),
      { expiresIn: '1h' }
    );

    const req = {
      headers: { authorization: `Bearer ${token}` },
      cookies: {},
    };
    const res = mockRes();
    await new Promise((resolve, reject) => {
      protect(req, res, (err) => (err ? reject(err) : resolve()));
    });

    expect(req.isStudentView).toBe(true);
    expect(String(req.user._id)).toBe(String(testStudent._id));
    expect(String(req.studentViewInstructor._id)).toBe(String(instructor._id));
    expect(req.studentViewCourseId).toBe(String(courseId));
  });

  it('rejects ended Student View session', async () => {
    session.active = false;
    session.leftAt = new Date();
    await session.save();

    const token = jwt.sign(
      {
        id: testStudent._id,
        role: 'student',
        tv: 0,
        studentView: {
          courseId: String(courseId),
          instructorUserId: String(instructor._id),
          sessionId: String(session._id),
        },
      },
      resolveJwtSecret(),
      { expiresIn: '1h' }
    );

    const req = { headers: { authorization: `Bearer ${token}` }, cookies: {} };
    const res = mockRes();
    await protect(req, res, () => {});
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toMatch(/ended|Student View/i);
  });
});
