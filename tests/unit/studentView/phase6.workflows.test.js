/**
 * Phase 6 — discussions, grades visibility, preview persist gate, limitations (P6-T1–T4).
 */
process.env.STUDENT_VIEW_ENABLED = 'true';
process.env.JWT_SECRET = 'student-view-phase6-secret';

const mongoose = require('mongoose');
const { createMongoMemoryServer } = require('../../mongoMemoryServer');

describe('Phase 6 Student View workflows', () => {
  let mongoServer;
  let User;
  let Course;
  let Module;
  let Thread;
  let DiscussionReply;
  let studentViewService;
  let discussionAccess;
  let gradeRelease;
  let limitations;
  let teacher;
  let realStudent;
  let course;
  let moduleDoc;
  let thread;
  let rootId;

  beforeAll(async () => {
    mongoServer = await createMongoMemoryServer();
    await mongoose.connect(mongoServer.getUri());
    User = require('../../../models/user.model');
    Course = require('../../../models/course.model');
    Module = require('../../../models/module.model');
    Thread = require('../../../models/thread.model');
    DiscussionReply = require('../../../models/discussionReply.model');
    studentViewService = require('../../../services/studentView/studentView.service');
    discussionAccess = require('../../../services/discussionAccess.service');
    gradeRelease = require('../../../services/gradeRelease.service');
    limitations = require('../../../services/studentView/limitations.service');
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
      Thread.deleteMany({}),
      DiscussionReply.deleteMany({}),
    ]);

    rootId = new mongoose.Types.ObjectId();
    teacher = await User.create({
      firstName: 'Teach',
      lastName: 'Er',
      email: 'teacher.p6@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootId,
      accountId: rootId,
    });
    realStudent = await User.create({
      firstName: 'Real',
      lastName: 'Student',
      email: 'real.p6@sv.com',
      password: 'Password1!',
      role: 'student',
      rootAccountId: rootId,
      accountId: rootId,
    });
    course = await Course.create({
      title: 'Phase 6 Course',
      description: 'Phase 6 discussion and grades course',
      instructor: teacher._id,
      rootAccountId: rootId,
      accountId: rootId,
      published: true,
      students: [realStudent._id],
    });
    moduleDoc = await Module.create({
      title: 'Mod',
      course: course._id,
      published: true,
    });
    thread = await Thread.create({
      title: 'Welcome',
      content: 'Discuss',
      course: course._id,
      module: moduleDoc._id,
      author: teacher._id,
      published: true,
      availableFrom: new Date(Date.now() - 86400000),
      settings: { allowComments: true },
    });
  });

  it('P6-T1: Test Student can reply; reply remains after Leave', async () => {
    const entered = await studentViewService.enterStudentView({
      instructor: teacher,
      courseId: course._id,
    });
    const testStudent = await User.findById(entered.testStudent._id);
    course = await Course.findById(course._id);

    await expect(
      discussionAccess.assertStudentCanReply(testStudent, thread, { now: new Date() })
    ).resolves.toBeTruthy();

    const reply = await DiscussionReply.create({
      threadId: thread._id,
      authorId: testStudent._id,
      content: 'Hello from Test Student',
      sanitizedContent: 'Hello from Test Student',
      depth: 0,
      path: '',
    });

    await studentViewService.leaveStudentView({
      actor: teacher,
      courseId: course._id,
      studentViewClaim: {
        instructorUserId: String(teacher._id),
        testStudentUserId: String(testStudent._id),
        courseId: String(course._id),
        sessionId: entered.session.id,
      },
    });

    const found = await DiscussionReply.findById(reply._id).lean();
    expect(found).toBeTruthy();
    expect(found.content).toBe('Hello from Test Student');
    expect(String(found.authorId)).toBe(String(testStudent._id));
  });

  it('P6-T2: unposted grade hidden for student audience; posted visible', () => {
    const assignment = { gradeReleaseMode: 'manual' };
    const hiddenSub = {
      _id: 's1',
      grade: 88,
      gradeHidden: true,
      gradesReleasedAt: null,
    };
    const postedSub = {
      _id: 's2',
      grade: 91,
      gradeHidden: false,
      gradesReleasedAt: new Date(),
    };

    const hiddenVis = gradeRelease.resolveStudentGradeVisibility(hiddenSub, assignment);
    expect(hiddenVis.scoreVisible).toBe(false);

    const postedVis = gradeRelease.resolveStudentGradeVisibility(postedSub, assignment);
    expect(postedVis.scoreVisible).toBe(true);

    const redacted = gradeRelease.redactSubmissionForStudent(hiddenSub, assignment);
    expect(redacted.grade).toBeUndefined();
    expect(redacted.gradeHidden).toBe(true);

    const shown = gradeRelease.redactSubmissionForStudent(postedSub, assignment);
    expect(shown.grade).toBe(91);
  });

  it('P6-T4: inbox / groups / peer limitations return documented 403 payload', () => {
    const req = { isStudentView: true, user: { isTestStudent: true, role: 'student' } };
    expect(limitations.isActingAsTestStudent(req)).toBe(true);
    expect(limitations.limitationJson('inbox')).toMatchObject({
      success: false,
      code: 'STUDENT_VIEW_LIMITATION',
      feature: 'inbox',
    });
    expect(limitations.limitationJson('groups').feature).toBe('groups');
    expect(limitations.limitationJson('peer_reviews').feature).toBe('peer_reviews');

    expect(() => limitations.assertNotTestStudentLimitation(req, 'inbox')).toThrow(
      /Inbox messaging/
    );
    expect(() =>
      limitations.assertNotTestStudentLimitation({ user: { role: 'student' } }, 'inbox')
    ).not.toThrow();
  });
});
