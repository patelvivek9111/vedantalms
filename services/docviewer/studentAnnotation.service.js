const { permissionRole } = require('../../utils/roles');
const Assignment = require('../../models/Assignment');
const Submission = require('../../models/Submission');
const DocumentAnnotation = require('../../models/documentAnnotation.model');
const FileAsset = require('../../models/fileAsset.model');
const { isConvertibleAsset } = require('./convert.service');
const assignmentAccess = require('../assignmentAccess.service');

function parseBool(value) {
  return value === true || value === 'true';
}

/**
 * Normalize + validate student_annotation fields on create/update payloads.
 * Mutates `assignmentData`.
 */
async function applyStudentAnnotationFields(body, assignmentData, { existing } = {}) {
  const isStudentAnnotation =
    body.isStudentAnnotation !== undefined
      ? parseBool(body.isStudentAnnotation)
      : existing
        ? Boolean(existing.isStudentAnnotation)
        : false;

  if (!isStudentAnnotation) {
    assignmentData.isStudentAnnotation = false;
    if (body.isStudentAnnotation !== undefined) {
      assignmentData.annotatableAttachmentId = null;
    }
    return assignmentData;
  }

  const annotatableRaw =
    body.annotatableAttachmentId !== undefined && body.annotatableAttachmentId !== ''
      ? body.annotatableAttachmentId
      : existing?.annotatableAttachmentId;

  const annotatableAttachmentId = annotatableRaw ? String(annotatableRaw) : '';
  if (!annotatableAttachmentId || annotatableAttachmentId === 'null' || annotatableAttachmentId === 'undefined') {
    const err = new Error('annotatableAttachmentId is required for student annotation assignments');
    err.statusCode = 400;
    throw err;
  }

  const asset = await FileAsset.findById(annotatableAttachmentId).lean();
  if (!asset || asset.isDeleted) {
    const err = new Error('Annotatable attachment not found');
    err.statusCode = 400;
    throw err;
  }
  if (!isConvertibleAsset(asset)) {
    const err = new Error('Annotatable attachment must be a PDF or Office (DOCX/PPTX/XLSX) file');
    err.statusCode = 400;
    throw err;
  }

  assignmentData.isStudentAnnotation = true;
  assignmentData.annotatableAttachmentId = asset._id;
  assignmentData.allowStudentUploads = false;
  assignmentData.isGradedQuiz = false;
  assignmentData.isOfflineAssignment = false;

  const fileAssets = Array.isArray(assignmentData.fileAssets)
    ? assignmentData.fileAssets.map(String)
    : existing?.fileAssets
      ? existing.fileAssets.map(String)
      : [];
  if (!fileAssets.includes(String(asset._id))) {
    assignmentData.fileAssets = [...(assignmentData.fileAssets || existing?.fileAssets || []), asset._id];
  }

  return assignmentData;
}

function httpError(statusCode, code, message) {
  return Object.assign(new Error(message), { statusCode, code });
}

/** Why handed-in work can't be replaced by another try, or null if it can. */
function newAttemptProblem(submission, assignment, now = new Date()) {
  if (submission.gradedAt || submission.grade != null || submission.finalGrade != null) {
    return httpError(409, 'ALREADY_MARKED', 'Your teacher has already marked this work, so it can\'t be replaced.');
  }
  if (assignment.dueDate && now > new Date(assignment.dueDate)) {
    return httpError(409, 'PAST_DUE', 'The due date has passed, so the work you handed in stays as it is.');
  }
  return null;
}

/**
 * Turn the student's new try into the handed-in work. The caller saves.
 * Until this point the earlier work is still what everyone sees.
 */
async function handInNewAttempt(submission, assignment) {
  const attempt = submission.annotationDraftAttempt;
  if (!attempt) {
    throw httpError(409, 'ALREADY_HANDED_IN', 'You have already handed this in.');
  }
  const problem = newAttemptProblem(submission, assignment);
  if (problem) throw problem;
  const drawn = await DocumentAnnotation.exists({
    submission: submission._id,
    attempt,
    createdBy: submission.student,
    deletedAt: null,
  });
  if (!drawn) {
    throw httpError(400, 'EMPTY_ATTEMPT', 'Your new try is empty. Add your marks to the sheet first.');
  }
  submission.annotationAttempt = attempt;
  submission.annotationDraftAttempt = null;
}

/**
 * Ensure a draft Submission exists so DocViewer marks can be attempt-scoped.
 * Handed-in work is never touched here: another try starts only when asked for with `newAttempt`,
 * and it waits next to the handed-in work until it is submitted.
 */
async function ensureDraftSubmission(user, assignmentId, { newAttempt = false } = {}) {
  if (!user || permissionRole(user) !== 'student') {
    const err = new Error('Only students can open a student annotation draft');
    err.statusCode = 403;
    throw err;
  }
  if (!assignmentId) {
    const err = new Error('assignmentId is required');
    err.statusCode = 400;
    throw err;
  }

  const assignment = await Assignment.findById(assignmentId);
  if (!assignment) {
    const err = new Error('Assignment not found');
    err.statusCode = 404;
    throw err;
  }
  if (!assignment.isStudentAnnotation || !assignment.annotatableAttachmentId) {
    const err = new Error('Assignment is not a student annotation assignment');
    err.statusCode = 400;
    throw err;
  }

  await assignmentAccess.assertStudentCanSubmitAssignment(user, assignment);

  let submission = await Submission.findOne({
    assignment: assignment._id,
    student: user._id,
    group: null,
  });

  if (!submission) {
    submission = await Submission.create({
      assignment: assignment._id,
      student: user._id,
      submittedBy: user._id,
      answers: {},
      submittedAt: new Date(),
      attemptStatus: 'in_progress',
      annotationAttempt: 1,
      submissionKind: 'student_annotation',
      files: [],
      fileAssets: [],
    });
  } else if (submission.attemptStatus === 'submitted') {
    if (!submission.annotationDraftAttempt && !newAttempt) {
      throw httpError(409, 'ALREADY_HANDED_IN', 'You have already handed this in.');
    }
    const problem = newAttemptProblem(submission, assignment);
    if (problem) throw problem;
    if (!submission.annotationDraftAttempt) {
      submission.annotationDraftAttempt = Math.max(1, Number(submission.annotationAttempt) || 1) + 1;
      await submission.save();
    }
  }

  return {
    submissionId: String(submission._id),
    annotationAttempt:
      submission.annotationDraftAttempt || Math.max(1, Number(submission.annotationAttempt) || 1),
    annotatableAttachmentId: String(assignment.annotatableAttachmentId),
    assignmentId: String(assignment._id),
  };
}

module.exports = {
  applyStudentAnnotationFields,
  ensureDraftSubmission,
  handInNewAttempt,
  newAttemptProblem,
  parseBool,
};
