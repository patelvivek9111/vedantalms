const { permissionRole } = require('../../utils/roles');
const Submission = require('../../models/Submission');
const Assignment = require('../../models/Assignment');
const fileAccessService = require('../fileAccess.service');
const { isCourseGradingStaff, ADMIN_ROLES } = require('../../middleware/academicPermissions');

function deny(message = 'Access denied') {
  const err = new Error(message);
  err.statusCode = 403;
  throw err;
}

function isStaffRole(user) {
  return (
    permissionRole(user) === 'platform_admin' ||
    ADMIN_ROLES.has(permissionRole(user)) ||
    permissionRole(user) === 'teacher' ||
    permissionRole(user) === 'teaching_assistant' ||
    permissionRole(user) === 'registrar' ||
    permissionRole(user) === 'department_admin'
  );
}

/**
 * Student may annotate only the assignment's annotatable course file when they own the submission.
 */
async function canStudentAnnotateCourseFile(user, asset, { submissionId, attempt } = {}) {
  if (!user || permissionRole(user) !== 'student') return false;
  if (!submissionId) return false;

  const assignment = await Assignment.findOne({
    isStudentAnnotation: true,
    annotatableAttachmentId: asset._id,
  })
    .select('_id annotatableAttachmentId isStudentAnnotation')
    .lean();
  if (!assignment) return false;

  const sub = await Submission.findById(submissionId).select('student assignment attemptStatus annotationDraftAttempt').lean();
  if (!sub) return false;
  if (String(sub.student) !== String(user._id)) return false;
  if (String(sub.assignment) !== String(assignment._id)) return false;
  // Handed-in work is read-only. Another try has its own marks, under its own attempt number.
  if (sub.attemptStatus === 'submitted') {
    return Boolean(sub.annotationDraftAttempt) && Number(attempt) === sub.annotationDraftAttempt;
  }
  return true;
}

/**
 * Whether the user may create/update/delete annotation geometry.
 */
async function canAnnotateAsset(user, asset, course, opts = {}) {
  if (!user) return false;
  if (permissionRole(user) === 'platform_admin' || ADMIN_ROLES.has(permissionRole(user))) return true;
  if (course && isCourseGradingStaff(user, course)) return true;
  // Harness / no course context: staff uploader only
  if (!course && isStaffRole(user) && String(asset.uploadedBy) === String(user._id)) {
    return true;
  }
  if (await canStudentAnnotateCourseFile(user, asset, opts)) {
    return true;
  }
  return false;
}

/**
 * Load asset + course after ACL, then decide annotate permission.
 */
async function assertCanAnnotate(
  user,
  fileAssetId,
  { ip, requestId, rootAccountId, submissionId, attempt } = {}
) {
  const { asset, course } = await fileAccessService.assertCanAccessFileAsset(user, fileAssetId, {
    ip,
    requestId,
    rootAccountId,
  });
  const resolvedCourse = course || (await fileAccessService.resolveCourseContext(asset));
  const allowed = await canAnnotateAsset(user, asset, resolvedCourse, { submissionId, attempt });
  if (!allowed) deny('Not allowed to annotate this document');
  return { asset, course: resolvedCourse };
}

/**
 * Read/list annotations: file ACL + peer isolation when submission-scoped.
 */
async function assertCanReadAnnotations(
  user,
  fileAssetId,
  { submissionId, ip, requestId, rootAccountId } = {}
) {
  const { asset, course } = await fileAccessService.assertCanAccessFileAsset(user, fileAssetId, {
    ip,
    requestId,
    rootAccountId,
  });
  const resolvedCourse = course || (await fileAccessService.resolveCourseContext(asset));

  if (submissionId && permissionRole(user) === 'student') {
    const sub = await Submission.findById(submissionId).select('student group').lean();
    if (!sub) deny('Submission not found');
    if (!(await fileAccessService.isOwnOrTeamSubmission(user, sub))) {
      deny('Cannot view annotations for another student');
    }
  }

  return { asset, course: resolvedCourse };
}

/**
 * Comment/reply permission: anyone who can read annotations may add/edit
 * comments (students reply on own submission; geometry stays staff-only unless student_annotation).
 */
async function assertCanComment(
  user,
  fileAssetId,
  { submissionId, ip, requestId, rootAccountId } = {}
) {
  return assertCanReadAnnotations(user, fileAssetId, {
    submissionId,
    ip,
    requestId,
    rootAccountId,
  });
}

module.exports = {
  canAnnotateAsset,
  canStudentAnnotateCourseFile,
  assertCanAnnotate,
  assertCanReadAnnotations,
  assertCanComment,
  isStaffRole,
};
