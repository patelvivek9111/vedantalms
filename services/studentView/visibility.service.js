const { permissionRole } = require('../../utils/roles');
/**
 * Student View / student read-path visibility helpers (Phase 3).
 * Prefer these over ad-hoc `role === 'student'` checks so act-as Test Student
 * and real students share the same publish gates.
 */

/**
 * True when the request should receive student-facing content filters.
 * @param {object} req Express request (or { user, isStudentView })
 */
function treatAsStudent(req) {
  if (!req) return false;
  if (req.isStudentView === true) return true;
  const role = String(permissionRole(req.user) || '').toLowerCase();
  return role === 'student';
}

/** Module list query fragment — students only see published modules. */
function studentModuleQuery(isStudent) {
  return isStudent ? { published: true } : {};
}

/**
 * Assignment list query fragment — published + available (Canvas unlock for list).
 * Detail view may still show locked-but-published items via assignmentAccess.
 */
function studentAssignmentListQuery(isStudent, now = new Date()) {
  if (!isStudent) return {};
  // Older assignments can be published with no availableFrom. Treat a missing
  // date as already available so graded work still appears on student grades.
  return {
    published: true,
    $or: [
      { availableFrom: null },
      { availableFrom: { $lte: now } },
    ],
  };
}

/**
 * Deny unpublished module for student/SV detail GETs.
 * @returns {{ ok: true } | { ok: false, status: number, message: string }}
 */
function assertStudentModuleReadable(isStudent, moduleDoc) {
  if (!isStudent) return { ok: true };
  if (!moduleDoc) {
    return { ok: false, status: 404, message: 'Module not found' };
  }
  if (moduleDoc.published === false) {
    return { ok: false, status: 404, message: 'Module not found' };
  }
  return { ok: true };
}

/**
 * Pages have no publish control of their own: a module's pages open and close with the module.
 * Group pages have no module, so they still go by their own flag.
 */
function assertStudentPageReadable(isStudent, pageDoc, moduleDoc) {
  if (!isStudent) return { ok: true };
  if (!pageDoc) {
    return { ok: false, status: 404, message: 'Page not found' };
  }
  const open = pageDoc.module ? moduleDoc?.published === true : pageDoc.published !== false;
  if (!open) {
    return { ok: false, status: 404, message: 'Page not found' };
  }
  return { ok: true };
}

module.exports = {
  treatAsStudent,
  studentModuleQuery,
  studentAssignmentListQuery,
  assertStudentModuleReadable,
  assertStudentPageReadable,
};
