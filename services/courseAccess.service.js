/**
 * Course- and tenant-scoped access checks for routes that load a course-owned
 * document by ID.
 *
 * Controlled by COURSE_ACCESS_MODE:
 *   - "enforce" (default): denials return 404 (other school) or 403 (same school, not allowed).
 *   - "log": never blocks reads. Denials are only logged as `course_access.denied`.
 *     Only for staging a change; it lets any signed-in user of the school read a
 *     course they are not on (for example another class's submissions).
 *   - "off": no checks, no logs.
 *
 * Role matrix:
 *   - platform_admin: always allowed.
 *   - Any user whose school differs from the course's school: denied (cross_tenant).
 *   - "staff" level: course instructor, course TA, and same-school admin,
 *     registrar or department_admin.
 *   - "member" level: everyone allowed at "staff", plus students on the course
 *     roster (this includes the course's Test Student used by Student View).
 */

const { permissionRole } = require('../utils/roles');
const { REGISTRAR_ROLES } = require('../middleware/academicPermissions');

const SCHOOL_STAFF_ROLES = new Set(['admin', ...REGISTRAR_ROLES]);

const stats = { checked: 0, denied: 0, enforced: 0, byRoute: {} };

function getMode() {
  // Blocking is the default: an unset or mistyped value must not leave reads open.
  const raw = String(process.env.COURSE_ACCESS_MODE || 'enforce').trim().toLowerCase();
  if (raw === 'log' || raw === 'off') return raw;
  return 'enforce';
}

function idOf(value) {
  if (!value) return null;
  return String(value._id || value);
}

function isOnRoster(user, course) {
  const uid = idOf(user);
  if (!uid) return false;
  return (course.students || []).some((s) => idOf(s) === uid);
}

/**
 * Pure decision: { allowed, reason }.
 * @param {{ user: object, rootAccountId?: any }} req
 * @param {object} course
 * @param {'staff'|'member'} level
 */
function evaluateCourseAccess(req, course, level = 'member') {
  const user = req?.user;
  if (!user) return { allowed: false, reason: 'unauthenticated' };
  if (!course) return { allowed: true, reason: 'no_course_context' };
  if (permissionRole(user) === 'platform_admin') return { allowed: true, reason: 'platform_admin' };

  const requestTenant = idOf(req.rootAccountId) || idOf(user.rootAccountId);
  const courseTenant = idOf(course.rootAccountId);
  if (requestTenant && courseTenant && requestTenant !== courseTenant) {
    return { allowed: false, reason: 'cross_tenant' };
  }

  if (SCHOOL_STAFF_ROLES.has(permissionRole(user))) return { allowed: true, reason: 'school_staff' };
  const uid = idOf(user);
  if (uid && idOf(course.instructor) === uid) return { allowed: true, reason: 'instructor' };
  if (uid && (course.teachingAssistants || []).some((t) => idOf(t) === uid)) {
    return { allowed: true, reason: 'teaching_assistant' };
  }

  if (level === 'member' && isOnRoster(user, course)) {
    return { allowed: true, reason: 'enrolled' };
  }

  return { allowed: false, reason: level === 'staff' ? 'not_course_staff' : 'not_course_member' };
}

/**
 * Check access and, depending on COURSE_ACCESS_MODE, log and/or block.
 * Returns true when the response has been sent (caller must stop).
 *
 * Pass `{ write: true }` from routes that change data: those are always
 * enforced, whatever COURSE_ACCESS_MODE says. The modes exist to stage the
 * read checks; a write by someone who may not touch the course is never
 * legitimate (access-audit gaps 9 and 10).
 */
function enforceCourseAccess(req, res, course, level, route, { write = false } = {}) {
  const mode = write ? 'enforce' : getMode();
  if (mode === 'off') return false;

  stats.checked += 1;
  const decision = evaluateCourseAccess(req, course, level);
  if (decision.allowed) return false;

  stats.denied += 1;
  stats.byRoute[route] = (stats.byRoute[route] || 0) + 1;

  const entry = {
    event: 'course_access.denied',
    mode,
    write,
    route,
    level,
    reason: decision.reason,
    userId: idOf(req.user),
    role: req.user?.role,
    userRootAccountId: idOf(req.user?.rootAccountId),
    requestRootAccountId: idOf(req.rootAccountId),
    courseId: idOf(course),
    courseRootAccountId: idOf(course?.rootAccountId),
    requestId: req.requestId,
  };
  if (req.log && typeof req.log.warn === 'function') {
    req.log.warn(entry, 'course_access.denied');
  } else {
    console.warn(JSON.stringify(entry));
  }

  if (mode !== 'enforce') return false;

  stats.enforced += 1;
  if (decision.reason === 'cross_tenant') {
    res.status(404).json({ success: false, message: 'Not found' });
  } else {
    res.status(403).json({ success: false, message: 'Not authorized for this course' });
  }
  return true;
}

function getCourseAccessStats() {
  return { mode: getMode(), ...stats, byRoute: { ...stats.byRoute } };
}

function resetCourseAccessStats() {
  stats.checked = 0;
  stats.denied = 0;
  stats.enforced = 0;
  stats.byRoute = {};
}

module.exports = {
  evaluateCourseAccess,
  enforceCourseAccess,
  getCourseAccessStats,
  resetCourseAccessStats,
  getMode,
};
