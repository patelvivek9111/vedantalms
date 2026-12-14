const { permissionRole } = require('../../utils/roles');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../../models/user.model');
const Course = require('../../models/course.model');
const Enrollment = require('../../models/enrollment.model');
const StudentViewSession = require('../../models/studentViewSession.model');
const { resolveJwtSecret } = require('../../utils/jwtSecret');
const { resolveJwtExpireString } = require('../../utils/jwtExpire');
const academicAuditService = require('../academicAudit.service');
const { isStudentViewEnabled } = require('./flags.service');
const {
  isCourseInstructor,
  isCourseTeachingAssistant,
} = require('../../middleware/academicPermissions');

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function assertStudentViewEnabled() {
  if (!isStudentViewEnabled()) {
    throw httpError('Student View is disabled on this platform', 403);
  }
}

function idOf(ref) {
  if (ref == null) return '';
  if (typeof ref === 'object' && ref._id != null) return String(ref._id);
  return String(ref);
}

/**
 * Teachers who may enter Student View for a course.
 * Admins always; course instructor; course TAs.
 */
function canManageStudentView(user, course) {
  if (!user || !course) return false;
  const role = String(permissionRole(user) || '').toLowerCase();
  if (role === 'admin' || role === 'platform_admin') return true;
  // Instructor of record (handles populated instructor docs)
  if (idOf(course.instructor) && idOf(course.instructor) === idOf(user._id)) return true;
  if (role === 'teacher' && isCourseInstructor(user, course)) return true;
  if (isCourseTeachingAssistant(user, course)) return true;
  // Some TAs are stored as role teacher but listed on teachingAssistants
  const tas = course.teachingAssistants || [];
  if (tas.some((id) => idOf(id) === idOf(user._id))) return true;
  return false;
}

function testStudentEmailForCourse(courseId) {
  // Must satisfy User email regex (\.\w{2,3}$). Use .com — .test is 4 chars and fails validation.
  return `sv.${String(courseId).toLowerCase()}@studentview.com`;
}

/**
 * Create or reuse the course-scoped Test Student + student_view enrollment.
 * Dual-writes Course.students[] for legacy roster checks.
 */
async function ensureTestStudent(course) {
  assertStudentViewEnabled();
  if (!course?._id) throw httpError('Course is required', 400);

  const courseId = course._id;
  const rootAccountId = course.rootAccountId || null;
  const email = testStudentEmailForCourse(courseId);

  let testStudent = await User.findOne({
    isTestStudent: true,
    testStudentCourseId: courseId,
  });

  if (!testStudent) {
    testStudent = await User.findOne({ email, rootAccountId: rootAccountId || undefined });
  }

  if (!testStudent) {
    const password = `Sv!${crypto.randomBytes(24).toString('hex')}`;
    testStudent = await User.create({
      firstName: 'Test',
      lastName: 'Student',
      email,
      password,
      role: 'student',
      isTestStudent: true,
      testStudentCourseId: courseId,
      rootAccountId: rootAccountId || undefined,
      accountId: course.accountId || rootAccountId || undefined,
      pendingPasswordSetup: false,
    });
  } else if (!testStudent.isTestStudent || String(testStudent.testStudentCourseId) !== String(courseId)) {
    testStudent.isTestStudent = true;
    testStudent.testStudentCourseId = courseId;
    testStudent.role = 'student';
    if (rootAccountId) testStudent.rootAccountId = rootAccountId;
    await testStudent.save();
  }

  let enrollment = await Enrollment.findOne({
    lmsCourseId: courseId,
    studentId: testStudent._id,
  });

  if (!enrollment) {
    enrollment = await Enrollment.create({
      studentId: testStudent._id,
      lmsCourseId: courseId,
      role: 'student',
      status: 'active',
      enrollmentType: 'student_view',
      rootAccountId: rootAccountId || undefined,
      accountId: course.accountId || rootAccountId || undefined,
      enrolledBy: { userId: null, source: 'system' },
      isOfficial: false,
      syncStatus: 'local',
    });
  } else if (enrollment.enrollmentType !== 'student_view' || enrollment.status !== 'active') {
    enrollment.enrollmentType = 'student_view';
    enrollment.status = 'active';
    enrollment.role = 'student';
    await enrollment.save();
  }

  // Legacy roster dual-write
  const sid = String(testStudent._id);
  const alreadyOnRoster = (course.students || []).some((s) => String(s) === sid);
  if (!alreadyOnRoster) {
    await Course.updateOne({ _id: courseId }, { $addToSet: { students: testStudent._id } });
  }

  // Heal legacy Course.students → Enrollment gaps so entering SV does not hide
  // real students from Enrollment-backed gradebook/People views.
  await backfillMissingEnrollmentsFromCourseStudents(course, testStudent._id);

  return { testStudent, enrollment };
}

/**
 * Create Enrollment rows for Course.students who have none yet (legacy roster).
 * Skips the Test Student (already ensured) and existing enrollments.
 */
async function backfillMissingEnrollmentsFromCourseStudents(course, testStudentId) {
  const rosterIds = (course.students || []).map((id) => String(id));
  if (!rosterIds.length) return;

  const existing = await Enrollment.find({
    lmsCourseId: course._id,
    studentId: { $in: rosterIds },
  })
    .select('studentId')
    .lean();
  const have = new Set(existing.map((e) => String(e.studentId)));
  const missing = rosterIds.filter(
    (id) => !have.has(id) && id !== String(testStudentId)
  );
  if (!missing.length) return;

  const rootAccountId = course.rootAccountId || undefined;
  await Enrollment.insertMany(
    missing.map((studentId) => ({
      studentId,
      lmsCourseId: course._id,
      role: 'student',
      status: 'active',
      enrollmentType: 'regular',
      rootAccountId,
      accountId: course.accountId || rootAccountId,
      enrolledBy: { userId: course.instructor || null, source: 'system' },
      isOfficial: false,
      syncStatus: 'local',
      statusHistory: [
        {
          status: 'active',
          at: new Date(),
          by: course.instructor || null,
          reason: 'Backfilled from Course.students during Student View enter',
        },
      ],
    })),
    { ordered: false }
  ).catch(() => {
    /* duplicate key races are fine */
  });
}

function signStudentViewToken({ instructor, testStudent, course, session }) {
  const secret = resolveJwtSecret();
  const expire = resolveJwtExpireString(instructor.rootAccountId || testStudent.rootAccountId);
  const tenantId = course.rootAccountId || instructor.rootAccountId || testStudent.rootAccountId;
  return jwt.sign(
    {
      id: testStudent._id,
      role: 'student',
      email: testStudent.email,
      tv: testStudent.tokenVersion || 0,
      rid: tenantId ? String(tenantId) : undefined,
      studentView: {
        courseId: String(course._id),
        testStudentUserId: String(testStudent._id),
        instructorUserId: String(instructor._id),
        sessionId: String(session._id),
      },
    },
    secret,
    { expiresIn: expire }
  );
}

function signInstructorToken(instructor) {
  return instructor.getSignedJwtToken();
}

async function loadCourseOrThrow(courseId) {
  if (!mongoose.Types.ObjectId.isValid(String(courseId))) {
    throw httpError('Course not found', 404);
  }
  const course = await Course.findById(courseId);
  if (!course) throw httpError('Course not found', 404);
  return course;
}

async function enterStudentView({ instructor, courseId, ip, requestId }) {
  assertStudentViewEnabled();
  const course = await loadCourseOrThrow(courseId);

  if (
    instructor.rootAccountId &&
    course.rootAccountId &&
    String(instructor.rootAccountId) !== String(course.rootAccountId) &&
    instructor.role !== 'platform_admin'
  ) {
    throw httpError('Course belongs to a different institution', 403);
  }

  if (!canManageStudentView(instructor, course)) {
    throw httpError('Not authorized to enter Student View for this course', 403);
  }

  const { testStudent, enrollment } = await ensureTestStudent(course);

  // End any other active SV sessions for this instructor on this course
  await StudentViewSession.updateMany(
    {
      courseId: course._id,
      instructorUserId: instructor._id,
      active: true,
    },
    { $set: { active: false, leftAt: new Date() } }
  );

  const session = await StudentViewSession.create({
    courseId: course._id,
    instructorUserId: instructor._id,
    testStudentUserId: testStudent._id,
    active: true,
    enteredAt: new Date(),
    rootAccountId: course.rootAccountId || instructor.rootAccountId,
    accountId: course.accountId || course.rootAccountId || instructor.rootAccountId,
  });

  await academicAuditService.recordAuditEvent({
    actorId: instructor._id,
    entityType: 'student_view',
    entityId: session._id,
    action: 'student_view_entered',
    severity: 'info',
    ip,
    requestId,
    rootAccountId: course.rootAccountId || instructor.rootAccountId,
    metadata: {
      courseId: String(course._id),
      testStudentUserId: String(testStudent._id),
    },
  });

  const token = signStudentViewToken({ instructor, testStudent, course, session });

  return {
    token,
    session: {
      id: String(session._id),
      courseId: String(course._id),
      active: true,
      enteredAt: session.enteredAt,
      testStudentUserId: String(testStudent._id),
      instructorUserId: String(instructor._id),
      bannerText: 'You are currently logged into Student View',
    },
    testStudent: {
      _id: String(testStudent._id),
      firstName: testStudent.firstName,
      lastName: testStudent.lastName,
      email: testStudent.email,
      isTestStudent: true,
    },
    enrollmentId: String(enrollment._id),
  };
}

async function leaveStudentView({
  actor,
  courseId,
  studentViewClaim,
  ip,
  requestId,
}) {
  assertStudentViewEnabled();
  const course = await loadCourseOrThrow(courseId);

  // Prefer claim instructor (SV token); otherwise actor must be managing instructor.
  let instructor;
  if (studentViewClaim?.instructorUserId) {
    instructor = await User.findById(studentViewClaim.instructorUserId);
  } else if (actor && !actor.isTestStudent) {
    instructor = actor;
  }

  if (!instructor) {
    throw httpError('Not authorized to leave Student View', 403);
  }

  if (!studentViewClaim && !canManageStudentView(instructor, course)) {
    throw httpError('Not authorized to leave Student View for this course', 403);
  }

  const filter = {
    courseId: course._id,
    instructorUserId: instructor._id,
    active: true,
  };
  if (studentViewClaim?.sessionId && mongoose.Types.ObjectId.isValid(studentViewClaim.sessionId)) {
    filter._id = studentViewClaim.sessionId;
  }

  const session = await StudentViewSession.findOne(filter).sort({ enteredAt: -1 });
  if (session) {
    session.active = false;
    session.leftAt = new Date();
    await session.save();

    await academicAuditService.recordAuditEvent({
      actorId: instructor._id,
      entityType: 'student_view',
      entityId: session._id,
      action: 'student_view_left',
      severity: 'info',
      ip,
      requestId,
      rootAccountId: course.rootAccountId || instructor.rootAccountId,
      metadata: {
        courseId: String(course._id),
        testStudentUserId: String(session.testStudentUserId),
      },
    });
  }

  const token = signInstructorToken(instructor);
  return {
    token,
    session: session
      ? {
          id: String(session._id),
          courseId: String(course._id),
          active: false,
          leftAt: session.leftAt,
        }
      : { courseId: String(course._id), active: false },
    instructor: {
      _id: String(instructor._id),
      firstName: instructor.firstName,
      lastName: instructor.lastName,
      email: instructor.email,
      role: instructor.role,
    },
  };
}

async function getStudentViewStatus({ actor, courseId, studentViewClaim }) {
  assertStudentViewEnabled();
  const course = await loadCourseOrThrow(courseId);

  const instructorId = studentViewClaim?.instructorUserId || (!actor?.isTestStudent ? actor?._id : null);
  if (!instructorId) {
    return { active: false, courseId: String(course._id) };
  }

  if (
    !studentViewClaim &&
    actor &&
    !canManageStudentView(actor, course)
  ) {
    throw httpError('Not authorized to view Student View status for this course', 403);
  }

  const session = await StudentViewSession.findOne({
    courseId: course._id,
    instructorUserId: instructorId,
    active: true,
  })
    .sort({ enteredAt: -1 })
    .lean();

  if (!session) {
    return { active: false, courseId: String(course._id) };
  }

  return {
    active: true,
    courseId: String(course._id),
    sessionId: String(session._id),
    testStudentUserId: String(session.testStudentUserId),
    instructorUserId: String(session.instructorUserId),
    enteredAt: session.enteredAt,
    bannerText: 'You are currently logged into Student View',
  };
}

/**
 * Resolve module + group assignment IDs for a course (course-scoped wipe).
 */
async function listCourseAssignmentIds(courseId) {
  const Module = require('../../models/module.model');
  const Assignment = require('../../models/Assignment');
  const GroupSet = require('../../models/GroupSet');

  const modules = await Module.find({ course: courseId }).select('_id').lean();
  const moduleIds = modules.map((m) => m._id);
  const moduleAssignments = moduleIds.length
    ? await Assignment.find({ module: { $in: moduleIds } }).select('_id').lean()
    : [];

  const groupSets = await GroupSet.find({ course: courseId }).select('_id').lean();
  const groupSetIds = groupSets.map((g) => g._id);
  const groupAssignments = groupSetIds.length
    ? await Assignment.find({
        isGroupAssignment: true,
        groupSet: { $in: groupSetIds },
      })
        .select('_id')
        .lean()
    : [];

  const ids = [...moduleAssignments, ...groupAssignments].map((a) => a._id);
  return [...new Set(ids.map((id) => String(id)))].map((id) => new mongoose.Types.ObjectId(id));
}

function emptyWipeCounts() {
  return {
    submissions: 0,
    submissionVersions: 0,
    documentAnnotations: 0,
    peerReviewAllocations: 0,
    courseEnrollmentGrades: 0,
    gradebookCellHistory: 0,
    courseStudentGradeOverrides: 0,
    discussionReplies: 0,
    discussionLegacyReplies: 0,
    discussionGrades: 0,
    discussionLikes: 0,
    discussionParticipations: 0,
    pollVotes: 0,
    attendanceRecords: 0,
    quizwaveResponses: 0,
    quizwaveParticipations: 0,
    gradeSnapshots: 0,
    todos: 0,
  };
}

/**
 * Wipe Test Student discussion activity for a course (replies, grades, likes, participation).
 * Only rows authored by / belonging to the Test Student are removed.
 */
async function wipeTestStudentDiscussions(courseId, testStudentId, wiped) {
  const Thread = require('../../models/thread.model');
  const DiscussionReply = require('../../models/discussionReply.model');
  const DiscussionParticipation = require('../../models/discussionParticipation.model');
  const discussionCounterService = require('../discussionCounter.service');

  const threads = await Thread.find({ course: courseId }).select('_id').lean();
  const threadIds = threads.map((t) => t._id);
  if (!threadIds.length) return;

  const replyRes = await DiscussionReply.deleteMany({
    threadId: { $in: threadIds },
    authorId: testStudentId,
  });
  wiped.discussionReplies = replyRes.deletedCount || 0;

  // Legacy embedded replies on Thread documents
  const legacyPull = await Thread.updateMany(
    { _id: { $in: threadIds } },
    { $pull: { replies: { author: testStudentId } } }
  );
  wiped.discussionLegacyReplies = legacyPull.modifiedCount || 0;

  // Test Student grades + likes on course threads
  const gradePull = await Thread.updateMany(
    { _id: { $in: threadIds }, 'studentGrades.student': testStudentId },
    { $pull: { studentGrades: { student: testStudentId } } }
  );
  wiped.discussionGrades = gradePull.modifiedCount || 0;

  const likePull = await Thread.updateMany(
    { _id: { $in: threadIds }, 'likes.user': testStudentId },
    { $pull: { likes: { user: testStudentId } } }
  );
  wiped.discussionLikes = likePull.modifiedCount || 0;

  // Likes left by Test Student on remaining (other users') replies
  await DiscussionReply.updateMany(
    { threadId: { $in: threadIds }, 'likes.user': testStudentId },
    { $pull: { likes: { user: testStudentId } } }
  );
  await Thread.updateMany(
    { _id: { $in: threadIds }, 'replies.likes.user': testStudentId },
    { $pull: { 'replies.$[].likes': { user: testStudentId } } }
  ).catch(() => {
    /* older Mongo may reject positional-all; non-fatal for SV wipe */
  });

  const partRes = await DiscussionParticipation.deleteMany({
    threadId: { $in: threadIds },
    userId: testStudentId,
  });
  wiped.discussionParticipations = partRes.deletedCount || 0;

  // Recompute counters for affected threads (best-effort)
  await Promise.all(
    threadIds.map((tid) =>
      discussionCounterService.recomputeCounters(tid).catch(() => null)
    )
  );
}

/**
 * Remove Test Student poll votes and decrement option tallies.
 */
async function wipeTestStudentPollVotes(courseId, testStudentId, wiped) {
  const Poll = require('../../models/poll.model');
  const polls = await Poll.find({
    course: courseId,
    'studentVotes.student': testStudentId,
  });

  let voteCount = 0;
  for (const poll of polls) {
    const votes = (poll.studentVotes || []).filter(
      (v) => String(v.student) === String(testStudentId)
    );
    if (!votes.length) continue;
    voteCount += votes.length;

    for (const vote of votes) {
      for (const optIndex of vote.selectedOptions || []) {
        if (
          typeof optIndex === 'number' &&
          poll.options[optIndex] &&
          typeof poll.options[optIndex].votes === 'number'
        ) {
          poll.options[optIndex].votes = Math.max(0, poll.options[optIndex].votes - 1);
        }
      }
    }

    poll.studentVotes = (poll.studentVotes || []).filter(
      (v) => String(v.student) !== String(testStudentId)
    );
    await poll.save();
  }
  wiped.pollVotes = voteCount;
}

/**
 * Remove Test Student from QuizWave sessions/responses for the course.
 */
async function wipeTestStudentQuizWave(courseId, testStudentId, wiped) {
  const { QuizSession, QuizResponse } = require('../../models/quizwave.model');

  const sessions = await QuizSession.find({ course: courseId }).select('_id').lean();
  const sessionIds = sessions.map((s) => s._id);

  if (sessionIds.length) {
    const respRes = await QuizResponse.deleteMany({
      session: { $in: sessionIds },
      student: testStudentId,
    });
    wiped.quizwaveResponses = respRes.deletedCount || 0;

    const pullRes = await QuizSession.updateMany(
      { _id: { $in: sessionIds }, 'participants.student': testStudentId },
      { $pull: { participants: { student: testStudentId } } }
    );
    wiped.quizwaveParticipations = pullRes.modifiedCount || 0;
  }

  // Also catch responses keyed by quiz belonging to this course
  const { QuizWave } = require('../../models/quizwave.model');
  const quizzes = await QuizWave.find({ course: courseId }).select('_id').lean();
  const quizIds = quizzes.map((q) => q._id);
  if (quizIds.length) {
    const extra = await QuizResponse.deleteMany({
      quiz: { $in: quizIds },
      student: testStudentId,
    });
    wiped.quizwaveResponses += extra.deletedCount || 0;
  }
}

/**
 * Destructive wipe of Test Student history for one course.
 *
 * Auth: course manager (`canManageStudentView`). Session may be active (SV JWT)
 * or inactive (instructor JWT after Leave). Does not delete Test Student user,
 * enrollment, or course content. Scoped strictly to the Test Student.
 */
async function resetTestStudentHistory({
  actor,
  courseId,
  studentViewClaim,
  ip,
  requestId,
}) {
  assertStudentViewEnabled();
  const course = await loadCourseOrThrow(courseId);

  let instructor;
  if (studentViewClaim?.instructorUserId) {
    instructor = await User.findById(studentViewClaim.instructorUserId);
  } else if (actor && !actor.isTestStudent) {
    instructor = actor;
  }

  if (!instructor) {
    throw httpError('Not authorized to reset Test Student', 403);
  }
  if (!canManageStudentView(instructor, course)) {
    throw httpError('Not authorized to reset Test Student for this course', 403);
  }

  let testStudent = await User.findOne({
    isTestStudent: true,
    testStudentCourseId: course._id,
  });
  if (
    !testStudent &&
    studentViewClaim?.testStudentUserId &&
    mongoose.Types.ObjectId.isValid(String(studentViewClaim.testStudentUserId))
  ) {
    testStudent = await User.findById(studentViewClaim.testStudentUserId);
  }

  if (!testStudent || !testStudent.isTestStudent) {
    return {
      courseId: String(course._id),
      testStudentUserId: null,
      wiped: emptyWipeCounts(),
      skipped: {
        reason: 'No Test Student found for this course',
      },
    };
  }

  const testStudentId = testStudent._id;
  const assignmentIds = await listCourseAssignmentIds(course._id);
  const wiped = emptyWipeCounts();

  const Submission = require('../../models/Submission');
  const SubmissionVersion = require('../../models/submissionVersion.model');
  const DocumentAnnotation = require('../../models/documentAnnotation.model');
  const PeerReviewAllocation = require('../../models/peerReviewAllocation.model');
  const CourseEnrollmentGrade = require('../../models/courseEnrollmentGrade.model');
  const GradebookCellHistory = require('../../models/gradebookCellHistory.model');
  const CourseStudentGradeOverride = require('../../models/courseStudentGradeOverride.model');
  const Attendance = require('../../models/attendance.model');
  const Todo = require('../../models/todo.model');
  const StudentCourseGradeSnapshot = require('../../models/studentCourseGradeSnapshot.model');

  let submissionIds = [];
  if (assignmentIds.length) {
    const subs = await Submission.find({
      assignment: { $in: assignmentIds },
      student: testStudentId,
    })
      .select('_id')
      .lean();
    submissionIds = subs.map((s) => s._id);

    if (submissionIds.length) {
      const verRes = await SubmissionVersion.deleteMany({
        $or: [
          { submission: { $in: submissionIds } },
          { assignment: { $in: assignmentIds }, student: testStudentId },
        ],
      });
      wiped.submissionVersions = verRes.deletedCount || 0;

      const annRes = await DocumentAnnotation.deleteMany({
        $or: [
          { submission: { $in: submissionIds } },
          { createdBy: testStudentId, submission: { $in: submissionIds } },
        ],
      });
      wiped.documentAnnotations = annRes.deletedCount || 0;

      const subRes = await Submission.deleteMany({
        _id: { $in: submissionIds },
      });
      wiped.submissions = subRes.deletedCount || 0;
    }

    const peerRes = await PeerReviewAllocation.deleteMany({
      assignment: { $in: assignmentIds },
      $or: [{ assessor: testStudentId }, { user: testStudentId }],
    });
    wiped.peerReviewAllocations = peerRes.deletedCount || 0;
  }

  const gradeRes = await CourseEnrollmentGrade.deleteMany({
    course: course._id,
    student: testStudentId,
  });
  wiped.courseEnrollmentGrades = gradeRes.deletedCount || 0;

  const histRes = await GradebookCellHistory.deleteMany({
    course: course._id,
    student: testStudentId,
  });
  wiped.gradebookCellHistory = histRes.deletedCount || 0;

  const overrideRes = await CourseStudentGradeOverride.deleteMany({
    course: course._id,
    student: testStudentId,
  });
  wiped.courseStudentGradeOverrides = overrideRes.deletedCount || 0;

  await wipeTestStudentDiscussions(course._id, testStudentId, wiped);
  await wipeTestStudentPollVotes(course._id, testStudentId, wiped);
  await wipeTestStudentQuizWave(course._id, testStudentId, wiped);

  const attRes = await Attendance.deleteMany({
    course: course._id,
    student: testStudentId,
  });
  wiped.attendanceRecords = attRes.deletedCount || 0;

  const snapRes = await StudentCourseGradeSnapshot.deleteMany({
    course: course._id,
    student: testStudentId,
  });
  wiped.gradeSnapshots = snapRes.deletedCount || 0;

  const todoRes = await Todo.deleteMany({
    user: testStudentId,
    courseId: course._id,
  });
  wiped.todos = todoRes.deletedCount || 0;

  await academicAuditService.recordAuditEvent({
    actorId: instructor._id,
    entityType: 'student_view',
    entityId: course._id,
    action: 'student_view_reset',
    severity: 'warning',
    ip,
    requestId,
    rootAccountId: course.rootAccountId || instructor.rootAccountId,
    metadata: {
      courseId: String(course._id),
      testStudentUserId: String(testStudentId),
      wiped,
      discussionsSkipped: false,
    },
  });

  return {
    courseId: String(course._id),
    testStudentUserId: String(testStudentId),
    wiped,
  };
}

module.exports = {
  isStudentViewEnabled,
  assertStudentViewEnabled,
  canManageStudentView,
  testStudentEmailForCourse,
  ensureTestStudent,
  enterStudentView,
  leaveStudentView,
  getStudentViewStatus,
  resetTestStudentHistory,
  listCourseAssignmentIds,
  signStudentViewToken,
  signInstructorToken,
};
