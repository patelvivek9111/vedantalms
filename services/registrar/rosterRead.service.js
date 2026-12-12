const Enrollment = require('../../models/enrollment.model');
const Course = require('../../models/course.model');
const User = require('../../models/user.model');
const { withTenantFilter } = require('../../utils/tenantContext');

const ACTIVE_STATUSES = ['active', 'completed'];

/**
 * Authoritative roster reads from Enrollment (teaching UX source of truth).
 * Falls back to Course.students when no Enrollment rows exist (legacy).
 */

async function listActiveStudentIds(
  courseId,
  { rootAccountId, includeCompleted = true, includeTestStudents = true } = {}
) {
  const statuses = includeCompleted ? ACTIVE_STATUSES : ['active'];
  const base = {
    lmsCourseId: courseId,
    role: 'student',
    status: { $in: statuses },
  };
  // Student View enrollments use enrollmentType: 'student_view'
  if (!includeTestStudents) {
    base.enrollmentType = { $ne: 'student_view' };
  }
  const filter = withTenantFilter(base, rootAccountId || undefined, {
    allowUnscoped: !rootAccountId,
  });

  const rows = await Enrollment.find(filter).select('studentId status enrollmentType').lean();
  const activeEnrollmentIds = rows.map((r) => r.studentId);

  // Any Enrollment row (including dropped) means the student is dual-written.
  // Legacy Course.students without an Enrollment must still appear — otherwise
  // creating the first Student View enrollment hides the rest of the roster.
  const anyEnrollmentFilter = withTenantFilter(
    { lmsCourseId: courseId, role: 'student' },
    rootAccountId || undefined,
    { allowUnscoped: !rootAccountId }
  );
  const anyRows = await Enrollment.find(anyEnrollmentFilter).select('studentId').lean();
  const hasEnrollment = new Set(anyRows.map((r) => String(r.studentId)));

  const course = await Course.findById(courseId).select('students rootAccountId').lean();
  const legacyOnly = (course?.students || []).filter((id) => !hasEnrollment.has(String(id)));

  const merged = [];
  const seen = new Set();
  for (const id of [...activeEnrollmentIds, ...legacyOnly]) {
    const key = String(id);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(id);
  }

  if (includeTestStudents) return merged;
  const { excludeTestStudentIds } = require('../studentView/testStudentFilter.service');
  return excludeTestStudentIds(merged);
}

async function listActiveStudents(
  courseId,
  {
    rootAccountId,
    select = 'firstName lastName email profilePicture role isTestStudent',
    includeTestStudents = true,
    testStudentsLast = true,
  } = {}
) {
  const ids = await listActiveStudentIds(courseId, { rootAccountId, includeTestStudents });
  if (!ids.length) return [];

  let effectiveSelect = select;
  if (!/\bisTestStudent\b/.test(String(select))) {
    effectiveSelect = `${select} isTestStudent`;
  }

  const users = await User.find({ _id: { $in: ids } }).select(effectiveSelect).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  let ordered = ids.map((id) => byId.get(String(id))).filter(Boolean);

  if (testStudentsLast && includeTestStudents) {
    ordered = [
      ...ordered.filter((u) => !u.isTestStudent),
      ...ordered.filter((u) => u.isTestStudent),
    ];
  }

  return ordered;
}

async function isActivelyEnrolled(userId, courseId, { rootAccountId } = {}) {
  const filter = withTenantFilter(
    {
      lmsCourseId: courseId,
      studentId: userId,
      status: { $in: ACTIVE_STATUSES },
    },
    rootAccountId || undefined,
    { allowUnscoped: !rootAccountId }
  );
  const row = await Enrollment.findOne(filter).select('_id').lean();
  if (row) return true;

  const course = await Course.findById(courseId).select('students').lean();
  if (!course?.students?.length) return false;
  return course.students.some((id) => String(id) === String(userId));
}

async function listCourseIdsForStudent(studentId, { rootAccountId, publishedOnly = false } = {}) {
  const filter = withTenantFilter(
    {
      studentId,
      status: { $in: ACTIVE_STATUSES },
      role: 'student',
    },
    rootAccountId || undefined,
    { allowUnscoped: !rootAccountId }
  );
  const rows = await Enrollment.find(filter).select('lmsCourseId').lean();
  if (rows.length) {
    const ids = rows.map((r) => r.lmsCourseId);
    if (!publishedOnly) return ids;
    const courses = await Course.find({ _id: { $in: ids }, published: true }).select('_id').lean();
    return courses.map((c) => c._id);
  }

  const q = { students: studentId };
  if (rootAccountId) q.rootAccountId = rootAccountId;
  if (publishedOnly) q.published = true;
  const courses = await Course.find(q).select('_id').lean();
  return courses.map((c) => c._id);
}

module.exports = {
  ACTIVE_STATUSES,
  listActiveStudentIds,
  listActiveStudents,
  isActivelyEnrolled,
  listCourseIdsForStudent,
};
