/**
 * The parent app. A parent sees only the children their guardian record is linked to, in their
 * own school. Every read starts from Guardian.userId = the signed-in parent, so a parent can never
 * reach a student they are not linked to, whatever id they send.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const ConsentRecord = require('../../models/sis/consentRecord.model');
const DailyAttendance = require('../../models/sis/dailyAttendance.model');
const Incident = require('../../models/sis/incident.model');
const LeaveRequest = require('../../models/sis/leaveRequest.model');
const ParentMessage = require('../../models/sis/parentMessage.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');
const attendance = require('./attendance.service');
const classes = require('./classes.service');

/** Consents a parent may give or withdraw in the app. */
const PARENT_CONSENT_PURPOSES = ['data_processing', 'apaar_id', 'photo_publication', 'communication_sms', 'communication_whatsapp', 'trips_and_events'];

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function oid(value, label = 'id') {
  if (!mongoose.Types.ObjectId.isValid(String(value || ''))) throw httpError(400, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(String(value));
}

function tenantOf(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  return oid(ctx.tenantId, 'institution');
}

const isOffice = (user) => ['admin', 'registrar'].includes(permissionRole(user));
const classLabel = (c) => (c ? (c.section ? `${c.classLevel}-${c.section}` : c.classLevel) : '');

async function myGuardian(ctx) {
  const tenantId = tenantOf(ctx);
  const guardian = await Guardian.findOne({ rootAccountId: tenantId, userId: ctx.actorId }).lean();
  if (!guardian) throw httpError(404, 'Your login is not linked to a child yet. Please contact the school office.', 'NOT_LINKED');
  return { tenantId, guardian };
}

/** The child, only if this parent is linked to them. */
async function myChild(ctx, studentId) {
  const { tenantId, guardian } = await myGuardian(ctx);
  const sid = oid(studentId, 'child');
  const link = await GuardianLink.findOne({ rootAccountId: tenantId, guardianId: guardian._id, studentId: sid, canViewRecords: { $ne: false } }).lean();
  if (!link) throw httpError(404, 'Child not found');
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).lean();
  if (!student) throw httpError(404, 'Child not found');
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, classLevel: student.classLevel, section: String(student.section || '').toUpperCase(), active: true })
    .sort({ academicYear: -1 })
    .lean();
  return { tenantId, guardian, link, student, cls };
}

function childView(student, cls, link) {
  return {
    _id: student._id,
    firstName: student.firstName,
    middleName: student.middleName,
    lastName: student.lastName,
    admissionNumber: student.admissionNumber,
    rollNumber: student.rollNumber,
    classLevel: student.classLevel,
    section: student.section,
    classLabel: classLabel(cls) || classLabel(student),
    status: student.status,
    relationship: link.relationship,
  };
}

async function children(ctx) {
  const { tenantId, guardian } = await myGuardian(ctx);
  const links = await GuardianLink.find({ rootAccountId: tenantId, guardianId: guardian._id, canViewRecords: { $ne: false } }).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.studentId) } }).lean();
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const out = [];
  for (const s of students) {
    const link = links.find((l) => String(l.studentId) === String(s._id));
    const cls = await ClassGroup.findOne({ rootAccountId: tenantId, classLevel: s.classLevel, section: String(s.section || '').toUpperCase(), active: true }).sort({ academicYear: -1 }).lean();
    const reg = await DailyAttendance.findOne({ rootAccountId: tenantId, date: today, period: -1, 'entries.studentId': s._id }).select('entries').lean();
    const todayStatus = reg ? reg.entries.find((e) => String(e.studentId) === String(s._id))?.status || null : null;
    const toAcknowledge = await Incident.countDocuments({ rootAccountId: tenantId, studentIds: s._id, shareWithParent: true, 'acknowledgements.studentId': { $ne: s._id } });
    out.push({ ...childView(s, cls, link), todayStatus, toAcknowledge });
  }
  return { guardian: { firstName: guardian.firstName, lastName: guardian.lastName }, children: out };
}

async function childAttendance(ctx, studentId, { month } = {}) {
  const { tenantId, student } = await myChild(ctx, studentId);
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : new Date().toISOString().slice(0, 7);
  const from = new Date(`${m}-01T00:00:00.000Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const regs = await DailyAttendance.find({ rootAccountId: tenantId, period: -1, 'entries.studentId': student._id, date: { $gte: from, $lt: to } })
    .select('date entries')
    .sort({ date: 1 })
    .lean();
  const days = regs.map((r) => ({ date: r.date.toISOString().slice(0, 10), status: r.entries.find((e) => String(e.studentId) === String(student._id)).status }));
  const summary = await attendance.studentSummary(ctx, student._id, {});
  return { month: m, days, monthSummary: attendance.summarise(days.map((d) => d.status)), overall: { percent: summary.percent, daysCounted: summary.daysCounted } };
}

async function childTimetable(ctx, studentId) {
  const { tenantId, cls } = await myChild(ctx, studentId);
  if (!cls) return { schedule: null, slots: [] };
  const t = await classes.classTimetable({ tenantId }, cls._id);
  return { schedule: t.schedule, slots: t.slots.map((s) => ({ day: s.day, periodIndex: s.periodIndex, subject: s.subject, teacherName: s.teacherName })) };
}

/** Homework: published assignments due from yesterday on, in the LMS courses linked to the child's class subjects. */
async function childHomework(ctx, studentId) {
  const { tenantId, cls } = await myChild(ctx, studentId);
  if (!cls) return [];
  const subjects = await ClassSubject.find({ rootAccountId: tenantId, classGroupId: cls._id, lmsCourseId: { $ne: null } }).lean();
  if (!subjects.length) return [];
  const Module = require('../../models/module.model');
  const Assignment = require('../../models/Assignment');
  const courseIds = subjects.map((s) => s.lmsCourseId);
  const modules = await Module.find({ course: { $in: courseIds } }).select('_id course').setOptions({ skipTenantScope: true }).lean();
  const courseOfModule = new Map(modules.map((m) => [String(m._id), String(m.course)]));
  const subjectOfCourse = new Map(subjects.map((s) => [String(s.lmsCourseId), s.subject]));
  const since = new Date(Date.now() - 86400000);
  const items = await Assignment.find({ module: { $in: modules.map((m) => m._id) }, published: true, dueDate: { $gte: since } })
    .select('title dueDate module')
    .sort({ dueDate: 1 })
    .limit(40)
    .setOptions({ skipTenantScope: true })
    .lean();
  return items.map((a) => ({ _id: a._id, title: a.title, dueDate: a.dueDate, subject: subjectOfCourse.get(courseOfModule.get(String(a.module))) || '' }));
}

async function childLeave(ctx, studentId) {
  const { tenantId, student } = await myChild(ctx, studentId);
  return LeaveRequest.find({ rootAccountId: tenantId, studentId: student._id }).sort({ fromDate: -1 }).limit(50).lean();
}

async function requestLeave(ctx, studentId, body = {}) {
  const { tenantId, student, cls } = await myChild(ctx, studentId);
  const day = (v) => {
    const d = new Date(`${String(v || '').slice(0, 10)}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime())) throw httpError(400, 'Invalid date');
    return d;
  };
  const fromDate = day(body.fromDate);
  const toDate = day(body.toDate || body.fromDate);
  if (toDate < fromDate) throw httpError(400, 'Leave must end on or after the day it starts');
  if ((toDate - fromDate) / 86400000 > 60) throw httpError(400, 'For leave longer than 60 days, please contact the office');
  if (fromDate < new Date(Date.now() - 30 * 86400000)) throw httpError(400, 'Leave can be asked for up to 30 days back');
  const doc = await LeaveRequest.create({
    studentId: student._id,
    fromDate,
    toDate,
    reason: body.reason,
    type: body.type,
    requestedBy: ctx.actorId,
    status: 'pending',
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  if (cls?.classTeacherId) {
    await notify(cls.classTeacherId, {
      title: 'Leave request',
      message: `${student.firstName}'s parent asked for leave from ${fromDate.toISOString().slice(0, 10)}.`,
      link: '/class-register',
      metadata: { kind: 'sis_leave_request', leaveId: String(doc._id) },
    });
  }
  return doc.toObject();
}

async function cancelLeave(ctx, studentId, leaveId) {
  const { tenantId, student } = await myChild(ctx, studentId);
  const doc = await LeaveRequest.findOne({ rootAccountId: tenantId, _id: oid(leaveId, 'leave'), studentId: student._id });
  if (!doc) throw httpError(404, 'Leave request not found');
  if (doc.status !== 'pending') throw httpError(409, 'Only a request still waiting can be cancelled');
  doc.status = 'cancelled';
  await doc.save();
  return doc.toObject();
}

/** The latest decision per purpose. */
async function childConsents(ctx, studentId) {
  const { tenantId, student } = await myChild(ctx, studentId);
  const rows = await ConsentRecord.find({ rootAccountId: tenantId, studentId: student._id }).sort({ decidedAt: -1 }).lean();
  const latest = new Map();
  for (const r of rows) if (!latest.has(r.purpose)) latest.set(r.purpose, r);
  return PARENT_CONSENT_PURPOSES.map((purpose) => {
    const r = latest.get(purpose);
    return { purpose, decision: r?.decision || null, decidedAt: r?.decidedAt || null, method: r?.method || null };
  });
}

async function decideConsent(ctx, studentId, { purpose, decision, note } = {}) {
  const { tenantId, student, guardian } = await myChild(ctx, studentId);
  if (!PARENT_CONSENT_PURPOSES.includes(purpose)) throw httpError(400, 'Unknown consent');
  if (!['granted', 'refused', 'withdrawn'].includes(decision)) throw httpError(400, 'Choose agree, do not agree or withdraw');
  const doc = await ConsentRecord.create({
    studentId: student._id,
    guardianId: guardian._id,
    purpose,
    decision,
    method: 'digital',
    note: String(note || '').slice(0, 500),
    decidedAt: new Date(),
    recordedBy: ctx.actorId,
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  await recordAuditEvent({
    actorId: ctx.actorId,
    entityType: 'sis.consent',
    entityId: doc._id,
    action: 'sis.consent.recorded_by_parent',
    after: { purpose, decision, studentId: String(student._id) },
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: tenantId,
  });
  return doc.toObject();
}

/** Current assignment scores for a student's login. The same numbers the teacher entered. */
async function liveGradesForLogin(tenantId, userId) {
  if (!userId) return [];
  const Enrollment = require('../../models/enrollment.model');
  const Course = require('../../models/course.model');
  const Module = require('../../models/module.model');
  const Assignment = require('../../models/Assignment');
  const Submission = require('../../models/Submission');
  const enrollments = await Enrollment.find({
    rootAccountId: tenantId,
    studentId: userId,
    role: 'student',
    status: { $in: ['active', 'completed'] },
  })
    .select('lmsCourseId')
    .lean();
  const courseIds = [...new Set(enrollments.map((e) => String(e.lmsCourseId)).filter(Boolean))];
  if (!courseIds.length) return [];
  const courses = await Course.find({ _id: { $in: courseIds } })
    .select('title catalog.courseCode instructor')
    .populate('instructor', 'firstName lastName email')
    .setOptions({ skipTenantScope: true })
    .lean();
  const modules = await Module.find({ course: { $in: courseIds } }).select('_id course').setOptions({ skipTenantScope: true }).lean();
  const courseOfModule = new Map(modules.map((m) => [String(m._id), String(m.course)]));
  const assignments = await Assignment.find({ module: { $in: modules.map((m) => m._id) } })
    .select('title totalPoints module published')
    .setOptions({ skipTenantScope: true })
    .lean();
  const submissions = await Submission.find({
    assignment: { $in: assignments.map((a) => a._id) },
    student: userId,
    grade: { $ne: null },
  })
    .select('assignment grade')
    .setOptions({ skipTenantScope: true })
    .lean();
  const scoreOf = new Map(submissions.map((s) => [String(s.assignment), s.grade]));
  const visibleAssignments = assignments.filter((a) => a.published || scoreOf.has(String(a._id)));
  return courses.map((course) => {
    const teacher = course.instructor && typeof course.instructor === 'object' ? course.instructor : null;
    return {
      courseId: course._id,
      title: course.title || 'Course',
      code: course.catalog?.courseCode || '',
      teacherId: teacher?._id || (course.instructor && typeof course.instructor !== 'object' ? course.instructor : null),
      teacherName: teacher ? `${teacher.firstName || ''} ${teacher.lastName || ''}`.trim() : '',
      teacherEmail: teacher?.email || '',
      items: visibleAssignments
        .filter((a) => courseOfModule.get(String(a.module)) === String(course._id))
        .map((a) => ({
          _id: a._id,
          title: a.title,
          score: scoreOf.has(String(a._id)) ? scoreOf.get(String(a._id)) : null,
          total: a.totalPoints ?? null,
        })),
    };
  });
}

async function childLiveGrades(ctx, studentId) {
  const { tenantId, student } = await myChild(ctx, studentId);
  return liveGradesForLogin(tenantId, student.userId);
}

async function childCourses(ctx, studentId) {
  const rows = await childLiveGrades(ctx, studentId);
  return rows.map(({ items, ...course }) => course);
}

function withoutAnswerKeys(assignment) {
  const copy = { ...assignment };
  if (!Array.isArray(copy.questions)) return copy;
  copy.questions = copy.questions.map((question) => {
    const { correctAnswer, correctAnswers, answer, answers, isCorrect, ...rest } = question || {};
    if (Array.isArray(rest.options)) {
      rest.options = rest.options.map((option) => {
        const { isCorrect: optionCorrect, ...kept } = option || {};
        return kept;
      });
    }
    return rest;
  });
  return copy;
}

/**
 * The grades page a student sees for one course, by login user id.
 * Shared by the parent app and the Office student 360.
 */
async function courseGradesForLogin(tenantId, user, courseId) {
  const userId = user?._id || user?.userId;
  if (!userId) throw httpError(404, 'This student does not have a school login yet');
  const courseOid = oid(courseId, 'course');
  const Enrollment = require('../../models/enrollment.model');
  const enrolled = await Enrollment.findOne({
    rootAccountId: tenantId,
    studentId: userId,
    lmsCourseId: courseOid,
    role: 'student',
    status: { $in: ['active', 'completed'] },
  })
    .select('_id')
    .lean();
  if (!enrolled) throw httpError(404, 'Course not found');

  const Course = require('../../models/course.model');
  const Module = require('../../models/module.model');
  const Assignment = require('../../models/Assignment');
  const Submission = require('../../models/Submission');
  const { studentModuleQuery, studentAssignmentListQuery } = require('../studentView/visibility.service');
  const gradeRelease = require('../gradeRelease.service');
  const { calculateCourseGradeForStudent, toStudentGradeApiResponse } = require('../gradeCalculation.service');
  const gradingPolicy = require('../gradingPolicy.service');
  const gradingPeriods = require('../gradingPeriod.service');

  const course = await Course.findOne({ _id: courseOid, rootAccountId: tenantId })
    .select('title catalog groups gradeScale gradingPeriodSettings instructor')
    .populate('instructor', 'firstName lastName')
    .lean();
  if (!course) throw httpError(404, 'Course not found');

  const now = new Date();
  const modules = await Module.find({ course: courseOid, ...studentModuleQuery(true) }).select('title').sort({ createdAt: 1 }).lean();
  const moduleIds = modules.map((m) => m._id);
  const assignments = moduleIds.length
    ? await Assignment.find({ module: { $in: moduleIds }, ...studentAssignmentListQuery(true, now) }).lean()
    : [];
  const byModule = new Map(moduleIds.map((id) => [String(id), []]));
  for (const assignment of assignments) {
    const bucket = byModule.get(String(assignment.module));
    if (bucket) bucket.push(withoutAnswerKeys(assignment));
  }

  const GroupSet = require('../../models/GroupSet');
  const courseGroupSets = await GroupSet.find({ course: courseOid }).select('_id').lean();
  const groupAssignments = courseGroupSets.length
    ? await Assignment.find({
        isGroupAssignment: true,
        groupSet: { $in: courseGroupSets.map((g) => g._id) },
        ...studentAssignmentListQuery(true, now),
      }).lean()
    : [];

  const individual = await Submission.find({
    assignment: { $in: assignments.map((a) => a._id) },
    student: userId,
  }).populate('assignment');
  const { loadGroupSubmissionsForStudent } = require('../gradeCalculationInputs.service');
  const groupLean = await loadGroupSubmissionsForStudent(groupAssignments, userId);
  const groupSubs = groupLean.length
    ? await Submission.find({ _id: { $in: groupLean.map((s) => s._id) } }).populate('assignment')
    : [];
  const submissions = [...individual, ...groupSubs].map((submission) =>
    gradeRelease.redactSubmissionForStudent(submission, submission.assignment)
  );

  const gradeResult = await calculateCourseGradeForStudent(userId, course);
  const { resolved } = await gradingPolicy.getCourseGradingContext(course);
  const periods = await gradingPeriods.listGradingPeriods(course._id);
  const teacher = course.instructor && typeof course.instructor === 'object' ? course.instructor : null;

  return {
    student: { _id: userId, firstName: user.firstName, lastName: user.lastName },
    course: {
      _id: course._id,
      title: course.title,
      catalog: course.catalog,
      groups: course.groups || [],
      gradeScale: course.gradeScale,
      gradingPeriodSettings: course.gradingPeriodSettings,
      teacherName: teacher ? `${teacher.firstName || ''} ${teacher.lastName || ''}`.trim() : '',
    },
    modules: modules.map((m) => ({ _id: m._id, title: m.title, assignments: byModule.get(String(m._id)) || [] })),
    groupAssignments: groupAssignments.map(withoutAnswerKeys),
    submissions,
    summary: toStudentGradeApiResponse(gradeResult),
    policy: resolved,
    gradingPeriods: periods,
  };
}

/** The grades page a student sees for one course, for a parent linked to that child. */
async function childCourseGrades(ctx, studentId, courseId) {
  const { tenantId, student } = await myChild(ctx, studentId);
  if (!student.userId) throw httpError(404, 'This student does not have a school login yet');
  return courseGradesForLogin(
    tenantId,
    { _id: student.userId, firstName: student.firstName, lastName: student.lastName },
    courseId
  );
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function mailPerson(tenantId, to, subject, text) {
  if (!to) return false;
  try {
    const { sendEmail } = require('../../utils/emailService');
    const sent = await sendEmail(to, subject, `<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`, text, { rootAccountId: tenantId });
    return sent?.success === true;
  } catch (err) {
    console.warn('Parent message email not sent:', err.message);
    return false;
  }
}

// ——— Messages ———

async function notify(userId, { title, message, link, metadata }) {
  if (!userId) return;
  try {
    const { createNotification } = require('../notification/notificationCreate.service');
    await createNotification(userId, { type: 'system', title, message, link, metadata });
  } catch (err) {
    console.warn('SIS notification not sent:', err.message);
  }
}

function threadView(t, viewer) {
  return {
    _id: t._id,
    studentId: t.studentId,
    subject: t.subject,
    lastMessageAt: t.lastMessageAt,
    unread: viewer === 'parent' ? t.unreadForParent : t.unreadForStaff,
    closed: t.closed,
    messages: t.messages,
  };
}

/** Staff replies show the person who wrote them, so a parent sees the teacher’s name. */
async function withStaffNames(views) {
  const ids = [...new Set(views.flatMap((t) => (t.messages || []).filter((m) => m.from === 'staff' && m.authorId).map((m) => String(m.authorId))))];
  if (!ids.length) return views;
  const User = require('../../models/user.model');
  const users = await User.find({ _id: { $in: ids } }).select('firstName lastName').setOptions({ skipTenantScope: true }).lean();
  const names = new Map(users.map((u) => [String(u._id), [u.firstName, u.lastName].filter(Boolean).join(' ')]));
  for (const t of views) {
    t.messages = (t.messages || []).map((m) => (m.from === 'staff' ? { ...m, authorName: names.get(String(m.authorId)) || '' } : m));
  }
  return views;
}

async function parentThreads(ctx, studentId) {
  const { tenantId, student } = await myChild(ctx, studentId);
  const rows = await ParentMessage.find({ rootAccountId: tenantId, studentId: student._id, parentUserId: ctx.actorId }).sort({ lastMessageAt: -1 }).limit(50).lean();
  return withStaffNames(rows.map((t) => threadView(t, 'parent')));
}

async function parentStartThread(ctx, studentId, { subject, body, courseId } = {}) {
  const { tenantId, student, guardian, cls } = await myChild(ctx, studentId);
  if (!String(body || '').trim()) throw httpError(400, 'Write a message');
  const recent = await ParentMessage.countDocuments({ rootAccountId: tenantId, parentUserId: ctx.actorId, createdAt: { $gte: new Date(Date.now() - 86400000) } });
  if (recent >= 10) throw httpError(429, 'You have started many conversations today. Please reply in an existing one.');
  let teacherId = cls?.classTeacherId || null;
  let teacherEmail = '';
  let teacherName = '';
  let linkedCourseId = null;
  if (courseId) {
    const courses = await liveGradesForLogin(tenantId, student.userId);
    const course = courses.find((c) => String(c.courseId) === String(courseId));
    if (!course) throw httpError(400, "Choose one of this student's courses");
    if (!course.teacherId) throw httpError(400, 'This course has no teacher yet');
    teacherId = course.teacherId;
    teacherEmail = course.teacherEmail;
    teacherName = course.teacherName;
    linkedCourseId = course.courseId;
  }
  const doc = await ParentMessage.create({
    studentId: student._id,
    guardianId: guardian._id,
    parentUserId: ctx.actorId,
    teacherId,
    courseId: linkedCourseId,
    subject: String(subject || '').trim() || `About ${student.firstName}`,
    messages: [{ from: 'parent', authorId: ctx.actorId, body }],
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  await notify(doc.teacherId, {
    title: 'Message from a parent',
    message: `${guardian.firstName} (${student.firstName}'s parent): ${doc.subject}`,
    link: '/parent-messages',
    metadata: { kind: 'sis_parent_message', threadId: String(doc._id) },
  });
  const text = `${guardian.firstName} wrote about ${student.firstName}:\n\n${doc.subject}\n\n${String(body).trim()}`;
  const emailed = await mailPerson(tenantId, teacherEmail, `Message from ${guardian.firstName} about ${student.firstName}`, text);
  const [view] = await withStaffNames([threadView(doc.toObject(), 'parent')]);
  return { ...view, emailed, teacherEmail, teacherName };
}

async function parentReply(ctx, studentId, threadId, { body } = {}) {
  const { tenantId, student, guardian } = await myChild(ctx, studentId);
  if (!String(body || '').trim()) throw httpError(400, 'Write a message');
  const doc = await ParentMessage.findOne({ rootAccountId: tenantId, _id: oid(threadId, 'conversation'), studentId: student._id, parentUserId: ctx.actorId });
  if (!doc) throw httpError(404, 'Conversation not found');
  if (doc.closed) throw httpError(409, 'This conversation was closed by the school. Please start a new one.');
  if (doc.messages.length >= 200) throw httpError(409, 'This conversation is full. Please start a new one.');
  doc.messages.push({ from: 'parent', authorId: ctx.actorId, body });
  doc.lastMessageAt = new Date();
  doc.unreadForStaff = true;
  doc.unreadForParent = false;
  await doc.save();
  await notify(doc.teacherId, {
    title: 'Reply from a parent',
    message: `${guardian.firstName} (${student.firstName}'s parent): ${doc.subject}`,
    link: '/parent-messages',
    metadata: { kind: 'sis_parent_message', threadId: String(doc._id) },
  });
  let teacherEmail = '';
  if (doc.teacherId) {
    const User = require('../../models/user.model');
    const teacher = await User.findById(doc.teacherId).select('email').setOptions({ skipTenantScope: true }).lean();
    teacherEmail = teacher?.email || '';
    await mailPerson(tenantId, teacherEmail, `Reply from ${guardian.firstName} about ${student.firstName}`, `${doc.subject}\n\n${String(body).trim()}`);
  }
  const [view] = await withStaffNames([threadView(doc.toObject(), 'parent')]);
  return view;
}

async function markParentRead(ctx, studentId, threadId) {
  const { tenantId, student } = await myChild(ctx, studentId);
  await ParentMessage.updateOne(
    { rootAccountId: tenantId, _id: oid(threadId, 'conversation'), studentId: student._id, parentUserId: ctx.actorId },
    { $set: { unreadForParent: false } }
  );
  return { ok: true };
}

/** Staff side: a teacher sees threads addressed to them; the Office sees all. */
async function staffThreads(ctx, { unread } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (!isOffice(ctx.user)) filter.teacherId = ctx.actorId;
  if (unread === 'true') filter.unreadForStaff = true;
  const rows = await ParentMessage.find(filter).sort({ lastMessageAt: -1 }).limit(100).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: rows.map((r) => r.studentId) } }).select('firstName lastName classLevel section').lean();
  const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: rows.map((r) => r.guardianId) } }).select('firstName lastName phone').lean();
  const s = new Map(students.map((x) => [String(x._id), x]));
  const g = new Map(guardians.map((x) => [String(x._id), x]));
  return withStaffNames(rows.map((t) => ({ ...threadView(t, 'staff'), student: s.get(String(t.studentId)) || null, guardian: g.get(String(t.guardianId)) || null })));
}

async function staffThreadOr404(ctx, threadId) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId, _id: oid(threadId, 'conversation') };
  if (!isOffice(ctx.user)) filter.teacherId = ctx.actorId;
  const doc = await ParentMessage.findOne(filter);
  if (!doc) throw httpError(404, 'Conversation not found');
  return doc;
}

async function staffReply(ctx, threadId, { body } = {}) {
  if (!String(body || '').trim()) throw httpError(400, 'Write a message');
  const doc = await staffThreadOr404(ctx, threadId);
  if (doc.messages.length >= 200) throw httpError(409, 'This conversation is full');
  doc.messages.push({ from: 'staff', authorId: ctx.actorId, body });
  doc.lastMessageAt = new Date();
  doc.unreadForParent = true;
  doc.unreadForStaff = false;
  doc.closed = false;
  await doc.save();
  await notify(doc.parentUserId, {
    title: 'Reply from school',
    message: doc.subject,
    link: '/parent',
    metadata: { kind: 'sis_parent_message', threadId: String(doc._id) },
  });
  const guardian = await Guardian.findById(doc.guardianId).select('email').setOptions({ skipTenantScope: true }).lean();
  await mailPerson(tenantOf(ctx), guardian?.email, `Reply from school: ${doc.subject}`, String(body).trim());
  return threadView(doc.toObject(), 'staff');
}

async function staffUpdate(ctx, threadId, { read, closed } = {}) {
  const doc = await staffThreadOr404(ctx, threadId);
  if (read !== undefined) doc.unreadForStaff = !read;
  if (closed !== undefined) doc.closed = Boolean(closed);
  await doc.save();
  return threadView(doc.toObject(), 'staff');
}

// ——— Office: give a guardian the parent app ———

/**
 * Create (or link) a Parent login for a guardian and email them a set-password link.
 * The link is also returned so the Office can share it on WhatsApp while SMS is not set up.
 */
async function grantAppAccess(ctx, guardianId) {
  const tenantId = tenantOf(ctx);
  const User = require('../../models/user.model');
  const AccountInvite = require('../../models/accountInvite.model');
  const guardian = await Guardian.findOne({ rootAccountId: tenantId, _id: oid(guardianId, 'guardian') });
  if (!guardian) throw httpError(404, 'Guardian not found');
  const email = String(guardian.email || '').toLowerCase().trim();
  if (!email) throw httpError(400, 'Add the parent’s email address first', 'EMAIL_REQUIRED');
  if (!(await GuardianLink.exists({ rootAccountId: tenantId, guardianId: guardian._id }))) throw httpError(400, 'Link this parent to a student first');

  let user = await User.findOne({ rootAccountId: tenantId, email }).setOptions({ skipTenantScope: true });
  if (user && user.role !== 'parent') throw httpError(409, 'This email already belongs to a staff or student login. Use another email for the parent.', 'EMAIL_IN_USE');
  if (user) {
    const other = await Guardian.findOne({ rootAccountId: tenantId, userId: user._id, _id: { $ne: guardian._id } }).lean();
    if (other) throw httpError(409, 'This parent login is already linked to another guardian record. Merge the two records instead.', 'LOGIN_LINKED');
  }
  let created = false;
  if (!user) {
    const { ensureAccountMembership } = require('../tenancy/accountMembership.service');
    user = await User.create({
      firstName: guardian.firstName,
      lastName: guardian.lastName || '-',
      email,
      password: `${crypto.randomBytes(24).toString('base64url')}Aa1!`,
      role: 'parent',
      pendingPasswordSetup: true,
      rootAccountId: tenantId,
      accountId: tenantId,
    });
    await ensureAccountMembership({ user, rootAccountId: tenantId, accountId: tenantId, role: 'parent' });
    created = true;
  }
  guardian.userId = user._id;
  await guardian.save();

  let inviteUrl = null;
  if (user.pendingPasswordSetup) {
    await AccountInvite.updateMany({ rootAccountId: tenantId, email, acceptedAt: null }, { $set: { expiresAt: new Date() } });
    const { invite, rawToken } = await AccountInvite.createInvite({ rootAccountId: tenantId, email, role: 'parent', invitedBy: ctx.actorId, ttlHours: 24 * 7 });
    const base = (process.env.FRONTEND_URL || process.env.PUBLIC_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
    inviteUrl = `${base}/accept-invite?token=${encodeURIComponent(rawToken)}`;
    try {
      const Account = require('../../models/account.model');
      const { sendEmail } = require('../../utils/emailService');
      const { buildAccountInviteEmail } = require('../../utils/inviteEmailTemplate');
      const account = await Account.findById(tenantId).select('name').lean();
      const mail = buildAccountInviteEmail({ accountName: account?.name, role: 'parent', inviteUrl, expiresAt: invite.expiresAt });
      await sendEmail(email, mail.subject, mail.html, mail.text, { rootAccountId: tenantId });
    } catch (err) {
      console.warn('Parent invite email not sent:', err.message);
    }
  }
  await recordAuditEvent({
    actorId: ctx.actorId,
    entityType: 'sis.guardian',
    entityId: guardian._id,
    action: 'sis.guardian.app_access_granted',
    after: { userId: String(user._id), created },
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: tenantId,
  });
  return { userId: user._id, email, created, inviteUrl, pendingSetup: Boolean(user.pendingPasswordSetup) };
}

async function revokeAppAccess(ctx, guardianId) {
  const tenantId = tenantOf(ctx);
  const guardian = await Guardian.findOne({ rootAccountId: tenantId, _id: oid(guardianId, 'guardian') });
  if (!guardian) throw httpError(404, 'Guardian not found');
  const before = guardian.userId;
  guardian.userId = null;
  await guardian.save();
  await recordAuditEvent({
    actorId: ctx.actorId,
    entityType: 'sis.guardian',
    entityId: guardian._id,
    action: 'sis.guardian.app_access_removed',
    before: { userId: before ? String(before) : null },
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: tenantId,
  });
  return { ok: true };
}

module.exports = {
  PARENT_CONSENT_PURPOSES,
  myChild,
  children,
  childAttendance,
  childTimetable,
  childHomework,
  liveGradesForLogin,
  courseGradesForLogin,
  childLiveGrades,
  childCourses,
  childCourseGrades,
  childLeave,
  requestLeave,
  cancelLeave,
  childConsents,
  decideConsent,
  parentThreads,
  parentStartThread,
  parentReply,
  markParentRead,
  staffThreads,
  staffReply,
  staffUpdate,
  grantAppAccess,
  revokeAppAccess,
};
