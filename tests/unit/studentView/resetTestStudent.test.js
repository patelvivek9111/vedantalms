/**
 * Phase 5 — Reset Test Student history (P5-T1–T6).
 */
process.env.STUDENT_VIEW_ENABLED = 'true';
process.env.JWT_SECRET = 'student-view-reset-unit-secret';

const mongoose = require('mongoose');
const { createMongoMemoryServer } = require('../../mongoMemoryServer');

describe('resetTestStudentHistory (Phase 5)', () => {
  let mongoServer;
  let User;
  let Course;
  let Module;
  let Assignment;
  let Submission;
  let Enrollment;
  let StudentViewSession;
  let studentViewService;
  let academicAuditService;
  let teacher;
  let outsider;
  let realStudent;
  let course;
  let moduleDoc;
  let assignment;
  let rootId;
  let recordSpy;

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
    academicAuditService = require('../../../services/academicAudit.service');
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    process.env.STUDENT_VIEW_ENABLED = 'true';
    if (recordSpy) recordSpy.mockRestore();
    recordSpy = jest
      .spyOn(academicAuditService, 'recordAuditEvent')
      .mockResolvedValue({ _id: 'audit1' });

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
      email: 'teacher.reset@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootId,
      accountId: rootId,
    });
    outsider = await User.create({
      firstName: 'Other',
      lastName: 'Teacher',
      email: 'other.reset@sv.com',
      password: 'Password1!',
      role: 'teacher',
      rootAccountId: rootId,
      accountId: rootId,
    });
    realStudent = await User.create({
      firstName: 'Real',
      lastName: 'Student',
      email: 'real.reset@sv.com',
      password: 'Password1!',
      role: 'student',
      rootAccountId: rootId,
      accountId: rootId,
    });
    course = await Course.create({
      title: 'Reset Course',
      description: 'Phase 5 reset course description',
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

  async function enterAndSubmit() {
    const entered = await studentViewService.enterStudentView({
      instructor: teacher,
      courseId: course._id,
    });
    const testStudentId = entered.testStudent._id;
    await Submission.create({
      assignment: assignment._id,
      student: testStudentId,
      submittedBy: testStudentId,
      submissionText: 'SV work to wipe',
      submittedAt: new Date(),
    });
    await Submission.create({
      assignment: assignment._id,
      student: realStudent._id,
      submittedBy: realStudent._id,
      submissionText: 'Real student keep me',
      submittedAt: new Date(),
    });
    return { entered, testStudentId };
  }

  it('P5-T1: reset deletes Test Student submissions for course', async () => {
    const { testStudentId } = await enterAndSubmit();
    const result = await studentViewService.resetTestStudentHistory({
      actor: teacher,
      courseId: course._id,
    });
    expect(result.wiped.submissions).toBe(1);
    expect(String(result.testStudentUserId)).toBe(String(testStudentId));

    const remaining = await Submission.find({ assignment: assignment._id }).lean();
    expect(remaining).toHaveLength(1);
    expect(String(remaining[0].student)).toBe(String(realStudent._id));
  });

  it('P5-T2: course content (assignments, modules) unchanged', async () => {
    await enterAndSubmit();
    await studentViewService.resetTestStudentHistory({
      actor: teacher,
      courseId: course._id,
    });
    const mod = await Module.findById(moduleDoc._id);
    const asn = await Assignment.findById(assignment._id);
    expect(mod).toBeTruthy();
    expect(mod.title).toBe('Module 1');
    expect(asn).toBeTruthy();
    expect(asn.title).toBe('Essay');
  });

  it('P5-T3: real student data untouched', async () => {
    await enterAndSubmit();
    await studentViewService.resetTestStudentHistory({
      actor: teacher,
      courseId: course._id,
    });
    const real = await Submission.findOne({ student: realStudent._id }).lean();
    expect(real.submissionText).toBe('Real student keep me');
  });

  it('P5-T4: non-instructor → 403', async () => {
    await enterAndSubmit();
    await expect(
      studentViewService.resetTestStudentHistory({
        actor: outsider,
        courseId: course._id,
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      studentViewService.resetTestStudentHistory({
        actor: realStudent,
        courseId: course._id,
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('P5-T5: after reset, Test Student can submit again', async () => {
    const { entered, testStudentId } = await enterAndSubmit();
    await studentViewService.resetTestStudentHistory({
      actor: teacher,
      courseId: course._id,
      studentViewClaim: {
        instructorUserId: String(teacher._id),
        testStudentUserId: String(testStudentId),
        courseId: String(course._id),
        sessionId: entered.session.id,
      },
    });

    expect(await Submission.countDocuments({ student: testStudentId })).toBe(0);

    await Submission.create({
      assignment: assignment._id,
      student: testStudentId,
      submittedBy: testStudentId,
      submissionText: 'Fresh after reset',
      submittedAt: new Date(),
    });
    expect(await Submission.countDocuments({ student: testStudentId })).toBe(1);
  });

  it('P5-T6: audit event student_view_reset', async () => {
    await enterAndSubmit();
    await studentViewService.resetTestStudentHistory({
      actor: teacher,
      courseId: course._id,
      ip: '127.0.0.1',
      requestId: 'req-reset-1',
    });
    expect(recordSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'student_view_reset',
        entityType: 'student_view',
        actorId: teacher._id,
        severity: 'warning',
        metadata: expect.objectContaining({
          courseId: String(course._id),
          discussionsSkipped: false,
        }),
      })
    );
  });

  it('works while SV session is active (claim instructor)', async () => {
    const { entered, testStudentId } = await enterAndSubmit();
    const result = await studentViewService.resetTestStudentHistory({
      actor: { _id: testStudentId, isTestStudent: true, role: 'student' },
      courseId: course._id,
      studentViewClaim: {
        instructorUserId: String(teacher._id),
        testStudentUserId: String(testStudentId),
        courseId: String(course._id),
        sessionId: entered.session.id,
      },
    });
    expect(result.wiped.submissions).toBe(1);
    const session = await StudentViewSession.findById(entered.session.id);
    expect(session.active).toBe(true);
  });

  it('wipes Test Student discussion replies/grades and keeps real student posts', async () => {
    const DiscussionReply = require('../../../models/discussionReply.model');
    const Thread = require('../../../models/thread.model');
    const DiscussionParticipation = require('../../../models/discussionParticipation.model');

    const { testStudentId } = await enterAndSubmit();
    const thread = await Thread.create({
      title: 'Intro',
      content: 'Say hi',
      course: course._id,
      module: moduleDoc._id,
      author: teacher._id,
      isGraded: true,
      totalPoints: 10,
      studentGrades: [
        { student: testStudentId, grade: 10 },
        { student: realStudent._id, grade: 8 },
      ],
    });
    await DiscussionReply.create({
      threadId: thread._id,
      authorId: testStudentId,
      content: 'SV reply wipe me',
      sanitizedContent: 'SV reply wipe me',
      course: course._id,
    });
    await DiscussionReply.create({
      threadId: thread._id,
      authorId: realStudent._id,
      content: 'Real reply keep me',
      sanitizedContent: 'Real reply keep me',
      course: course._id,
    });
    await DiscussionParticipation.create({
      threadId: thread._id,
      userId: testStudentId,
      hasPosted: true,
    });

    const result = await studentViewService.resetTestStudentHistory({
      actor: teacher,
      courseId: course._id,
    });
    expect(result.wiped.discussionReplies).toBe(1);
    expect(result.wiped.discussionParticipations).toBe(1);
    expect(result.skipped?.discussions).toBeUndefined();

    expect(await DiscussionReply.countDocuments({ authorId: testStudentId })).toBe(0);
    expect(await DiscussionReply.countDocuments({ authorId: realStudent._id })).toBe(1);

    const refreshed = await Thread.findById(thread._id).lean();
    expect(refreshed.studentGrades).toHaveLength(1);
    expect(String(refreshed.studentGrades[0].student)).toBe(String(realStudent._id));
  });

  it('wipes Test Student poll votes and decrements option tallies', async () => {
    const Poll = require('../../../models/poll.model');
    const { testStudentId } = await enterAndSubmit();
    const poll = await Poll.create({
      course: course._id,
      title: 'Favorite color?',
      createdBy: teacher._id,
      endDate: new Date(Date.now() + 86400000),
      options: [
        { text: 'Red', votes: 2 },
        { text: 'Blue', votes: 1 },
      ],
      studentVotes: [
        { student: testStudentId, selectedOptions: [0], votedAt: new Date() },
        { student: realStudent._id, selectedOptions: [0], votedAt: new Date() },
      ],
    });

    const result = await studentViewService.resetTestStudentHistory({
      actor: teacher,
      courseId: course._id,
    });
    expect(result.wiped.pollVotes).toBe(1);

    const refreshed = await Poll.findById(poll._id).lean();
    expect(refreshed.studentVotes).toHaveLength(1);
    expect(String(refreshed.studentVotes[0].student)).toBe(String(realStudent._id));
    expect(refreshed.options[0].votes).toBe(1);
  });

  it('wipes Test Student attendance records only', async () => {
    const Attendance = require('../../../models/attendance.model');
    const { testStudentId } = await enterAndSubmit();
    const day = new Date('2026-01-15T12:00:00.000Z');
    await Attendance.create({
      course: course._id,
      student: testStudentId,
      date: day,
      status: 'present',
      markedBy: teacher._id,
    });
    await Attendance.create({
      course: course._id,
      student: realStudent._id,
      date: day,
      status: 'present',
      markedBy: teacher._id,
    });

    const result = await studentViewService.resetTestStudentHistory({
      actor: teacher,
      courseId: course._id,
    });
    expect(result.wiped.attendanceRecords).toBe(1);
    expect(await Attendance.countDocuments({ student: testStudentId })).toBe(0);
    expect(await Attendance.countDocuments({ student: realStudent._id })).toBe(1);
  });
});
