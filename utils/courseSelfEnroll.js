/**
 * Student self-enrollment: catalog vs QR.
 * - catalog: unchanged — join roster immediately if there is capacity (or teacher override when full); else waitlist.
 * - qr: when there is capacity, student/admin goes to instructor pending approval (not on roster). Full course → same waitlist as catalog.
 * @param {{ userId: string, userRole: string, course: import('mongoose').Document, enrollmentSource?: 'catalog'|'qr' }} params
 * @param {object} Todo — todo model (injected to avoid circular requires in tests)
 * @param {() => Promise<void>} migrateExistingNotifications
 * @param {(course: object, Todo: object) => Promise<void>} removeEnrollmentSummaryTodos
 * @param {(course: object, Todo: object) => Promise<void>} syncEnrollmentAttentionTodo
 */
const DAY = 24 * 60 * 60 * 1000;

/**
 * Who may self-enroll at all (access-audit gap 4). Returns a refusal or null.
 * - Only users of the course's own school (another school's course looks missing).
 * - Teachers joining from the catalog need the course's "Allow teacher enrollment"
 *   setting. A join code or QR from the instructor is an explicit invite and is
 *   not affected.
 * - The catalog only takes people into courses it lists: published, not archived,
 *   "Public in catalog" on. A join code still works for a course that is
 *   not listed.
 * - No self-enrollment after the course's enrollment deadline (the whole
 *   deadline day still counts).
 */
function selfEnrollRefusal({ userRole, userRootAccountId, course, enrollmentSource, now = new Date() }) {
  if (userRole === 'platform_admin') return null;
  const courseSchool = course.rootAccountId ? String(course.rootAccountId._id || course.rootAccountId) : null;
  const userSchool = userRootAccountId ? String(userRootAccountId._id || userRootAccountId) : null;
  if (courseSchool && userSchool && courseSchool !== userSchool) {
    return { statusCode: 404, body: { success: false, joinState: 'not_found', message: 'Course not found' } };
  }
  const refuse = (joinState, message) => ({ statusCode: 403, body: { success: false, joinState, message } });
  if (course.operationalStatus === 'archived') {
    return refuse('course_archived', 'This course is archived');
  }
  if (enrollmentSource === 'catalog') {
    if (!course.published || !course.catalog?.isPublic) {
      return refuse('not_in_catalog', "This course isn't open to join from the catalog. Ask the teacher for a join code.");
    }
  }
  if (userRole === 'teacher' && enrollmentSource === 'catalog' && !course.catalog?.allowTeacherEnrollment) {
    return {
      statusCode: 403,
      body: {
        success: false,
        joinState: 'teacher_enrollment_not_allowed',
        message: 'This course does not allow teachers to enroll',
      },
    };
  }
  const deadline = course.catalog?.enrollmentDeadline ? new Date(course.catalog.enrollmentDeadline) : null;
  if (deadline && !Number.isNaN(deadline.getTime()) && now.getTime() >= deadline.getTime() + DAY) {
    return {
      statusCode: 403,
      body: {
        success: false,
        joinState: 'enrollment_deadline_passed',
        message: 'The enrollment deadline for this course has passed',
      },
    };
  }
  return null;
}

async function courseSelfEnroll(
  { userId, userRole, userRootAccountId, course, enrollmentSource = 'catalog' },
  Todo,
  migrateExistingNotifications,
  removeEnrollmentSummaryTodos,
  syncEnrollmentAttentionTodo
) {
  const { joinCheck, claimSeat, joinWaitlist } = require('../services/courseJoin.service');
  const check = await joinCheck(
    course,
    { _id: userId, role: userRole, rootAccountId: userRootAccountId },
    { enrollmentSource }
  );
  if (check.refusal) return check.refusal;

  await migrateExistingNotifications();

  const forceApprovalRequest = check.needsApproval;

  const refreshInstructorEnrollmentTodos = async (doc) => {
    await removeEnrollmentSummaryTodos(doc, Todo);
    await syncEnrollmentAttentionTodo(doc, Todo);
  };

  const sid = userId.toString();
  const fromQr = enrollmentSource === 'qr';

  if (course.students.some((id) => id.toString() === sid)) {
    return {
      statusCode: 400,
      body: {
        success: false,
        joinState: 'already_enrolled',
        message: fromQr
          ? "You're already enrolled in this course — you don't need to scan the QR code again."
          : 'Already enrolled in this course',
      },
    };
  }

  const onWaitlist = course.waitlist.some((entry) => entry.student.toString() === sid);
  if (onWaitlist) {
    return {
      statusCode: 400,
      body: {
        success: false,
        joinState: 'already_waitlist',
        message: fromQr
          ? "You're already on the instructor's waitlist for this course. Please wait — scanning the QR code again won't change your place."
          : 'You are already on the waitlist for this course',
      },
    };
  }

  const existingPending = course.enrollmentRequests.find(
    (request) => request.student.toString() === sid && request.status === 'pending'
  );
  if (existingPending) {
    return {
      statusCode: 400,
      body: {
        success: false,
        joinState: 'already_pending',
        message: fromQr
          ? "You're already on the instructor's approval list for this course — waiting for them to approve your join request. You don't need to scan the QR code again."
          : 'Enrollment request already pending',
      },
    };
  }

  const courseFull = check.limit && course.students.length >= check.limit;

  const addToWaitlist = async () => {
    const waiting = await joinWaitlist(course._id, userId);
    if (!waiting) {
      return { statusCode: 400, body: { success: false, joinState: 'already_joined', message: 'You have already joined this course or its waitlist' } };
    }
    await refreshInstructorEnrollmentTodos(waiting);
    const { position } = waiting.waitlist.find((entry) => entry.student.toString() === sid);
    return {
      statusCode: 200,
      body: {
        success: true,
        message: `This course is full. You are number ${position} on the waitlist.`,
        waitlisted: true,
        position,
      },
    };
  };

  if (courseFull) {
    if (userRole === 'teacher') {
      await enrollViaWritePrimary(course, userId, userId, 'teacher');
      await refreshInstructorEnrollmentTodos(course);
      return {
        statusCode: 200,
        body: {
          success: true,
          message: 'Successfully enrolled in the course! (Capacity overridden by teacher)',
          capacityOverridden: true,
        },
      };
    }
    return addToWaitlist();
  }

  const needsQrApproval =
    forceApprovalRequest ||
    (enrollmentSource === 'qr' && (userRole === 'student' || userRole === 'admin'));

  if (needsQrApproval) {
    course.enrollmentRequests.push({
      student: userId,
      status: 'pending',
      requestDate: new Date(),
    });
    await course.save();
    await refreshInstructorEnrollmentTodos(course);
    return {
      statusCode: 200,
      body: {
        success: true,
        awaitingTeacherApproval: true,
        courseTitle: course.title,
        message: forceApprovalRequest
          ? `This section requires instructor approval. Your request to join "${course.title}" has been sent.`
          : `Your request to join "${course.title}" has been sent. Please wait for your instructor to approve your enrollment.`,
        enrollmentMethod: forceApprovalRequest ? 'approval' : undefined,
      },
    };
  }

  // Someone else may have taken the last place since the course was read.
  const joined = await claimSeat(course._id, userId, check.limit);
  if (!joined) return addToWaitlist();
  await enrollViaWritePrimary(joined, userId, userId, 'self');
  await refreshInstructorEnrollmentTodos(joined);
  return {
    statusCode: 200,
    body: { success: true, message: 'Successfully enrolled in the course!' },
  };
}

/** EnrollmentWrite primary; Course.students mirror is intentional fallback only. */
async function enrollViaWritePrimary(course, studentId, actorId, source) {
  try {
    const { activateEnrollment } = require('../services/registrar/enrollmentWrite.service');
    await activateEnrollment({
      course,
      studentId,
      actorId,
      source,
      mirrorCourseStudents: true,
    });
  } catch (err) {
    console.warn('EnrollmentWrite primary failed; Course.students fallback:', err.message);
    const sid = String(studentId);
    if (!(course.students || []).some((id) => String(id) === sid)) {
      course.students.push(studentId);
      await course.save();
    }
  }
}

async function dualWriteActive(course, studentId, actorId, source) {
  return enrollViaWritePrimary(course, studentId, actorId, source);
}

async function ensureEnrollmentQrToken(Course, courseDoc) {
  if (courseDoc.enrollmentQrToken) return courseDoc.enrollmentQrToken;
  const crypto = require('crypto');
  for (let i = 0; i < 8; i++) {
    const token = crypto.randomBytes(18).toString('base64url');
    const exists = await Course.exists({ enrollmentQrToken: token, _id: { $ne: courseDoc._id } });
    if (!exists) {
      courseDoc.enrollmentQrToken = token;
      courseDoc.markModified('enrollmentQrToken');
      await courseDoc.save();
      return token;
    }
  }
  throw new Error('Failed to allocate enrollment QR token');
}

/** Crockford-style alphabet (no 0/O, 1/I/L) for an 8-character join code. */
const ENROLLMENT_JOIN_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

async function ensureEnrollmentJoinCode(Course, courseDoc) {
  const existing = courseDoc.enrollmentJoinCode;
  if (existing && String(existing).length === 8) return String(existing).toUpperCase();
  const crypto = require('crypto');
  for (let attempt = 0; attempt < 24; attempt++) {
    let code = '';
    for (let j = 0; j < 8; j++) {
      code += ENROLLMENT_JOIN_CODE_ALPHABET[crypto.randomInt(0, ENROLLMENT_JOIN_CODE_ALPHABET.length)];
    }
    const exists = await Course.exists({ enrollmentJoinCode: code, _id: { $ne: courseDoc._id } });
    if (!exists) {
      courseDoc.enrollmentJoinCode = code;
      courseDoc.markModified('enrollmentJoinCode');
      await courseDoc.save();
      return code;
    }
  }
  throw new Error('Failed to allocate enrollment join code');
}

module.exports = { courseSelfEnroll, selfEnrollRefusal, ensureEnrollmentQrToken, ensureEnrollmentJoinCode };
