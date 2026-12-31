const { permissionRole } = require('../../utils/roles');
const Submission = require('../../models/Submission');
const fileAssetService = require('../fileAsset.service');
const { resolveCourseForAssignment, assertCourseFilesMutable } = require('../fileLifecycle.service');
const { isCourseGradingStaff, ADMIN_ROLES } = require('../../middleware/academicPermissions');
const exportService = require('./export.service');
const sessionService = require('./session.service');
const { ANNOTATED_PDF_SOURCE } = require('./annotation.service');

function deny(message, statusCode = 403) {
  const err = new Error(message);
  err.statusCode = statusCode;
  throw err;
}

function isStaffUser(user) {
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
 * Build the annotated PDF and attach it as a teacher feedback FileAsset on the session's submission.
 */
async function attachAnnotatedPdfToFeedback(user, sessionId, opts = {}) {
  if (!isStaffUser(user)) {
    deny('Only grading staff can add annotated PDFs to student feedback');
  }

  const { session } = await sessionService.loadSessionAsset(user, sessionId, opts);
  if (!session.submissionId) {
    deny('This DocViewer session is not linked to a student submission', 400);
  }

  const submission = await Submission.findById(session.submissionId);
  if (!submission) {
    deny('Submission not found', 404);
  }

  const course = await resolveCourseForAssignment(submission.assignment);
  if (course) {
    if (!isCourseGradingStaff(user, course) && permissionRole(user) !== 'platform_admin' && !ADMIN_ROLES.has(permissionRole(user))) {
      deny('Not allowed to attach feedback for this course');
    }
    await assertCourseFilesMutable(course, user, { action: 'feedback_file_update' });
  }

  const marksAt = new Date();
  const exported = await exportService.buildAnnotatedPdf(user, sessionId, opts);
  const file = {
    buffer: exported.buffer,
    originalname: exported.filename,
    mimetype: exported.contentType,
    size: exported.buffer.length,
  };

  const asset = await fileAssetService.createFileAsset({
    file,
    uploadedBy: user,
    category: 'feedback',
    visibility: 'course',
    accessScope: { enrolledOnly: true, ownerOnly: false },
    courseId: course?._id || null,
    assignmentId: submission.assignment,
    submissionId: submission._id,
    metadata: {
      ip: opts.ip,
      requestId: opts.requestId,
      source: ANNOTATED_PDF_SOURCE,
      sourceFileAssetId: String(session.fileAssetId),
      marksAt,
    },
  });

  const previousIds = (submission.teacherFeedbackFileAssets || []).map(String);
  const nextIds = [...previousIds, String(asset._id)];
  submission.teacherFeedbackFileAssets = nextIds;
  submission.teacherFeedbackFiles = nextIds.map((id) => fileAssetService.buildDownloadPath(id));
  await submission.save();

  return {
    fileAsset: fileAssetService.serializeFileAsset(asset, user._id),
    submissionId: String(submission._id),
    teacherFeedbackFileAssetIds: nextIds,
  };
}

module.exports = {
  attachAnnotatedPdfToFeedback,
  isStaffUser,
};
