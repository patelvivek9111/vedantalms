const { permissionRole } = require('../utils/roles');
const crypto = require('crypto');
const FileAsset = require('../models/fileAsset.model');
const Course = require('../models/course.model');
const Submission = require('../models/Submission');
const Assignment = require('../models/Assignment');
const {
  isEnrolledStudent,
  isCourseGradingStaff,
  canViewCourseGrades,
  ADMIN_ROLES,
  REGISTRAR_ROLES,
} = require('../middleware/academicPermissions');
const { resolveCourseForAssignment } = require('./fileLifecycle.service');
const ferpaAudit = require('./ferpaAudit.service');

function accessDenied(message = 'Access denied') {
  const err = new Error(message);
  err.statusCode = 403;
  return err;
}

async function loadFileAsset(fileAssetId) {
  const asset = await FileAsset.findById(fileAssetId);
  if (!asset || asset.isDeleted) {
    const err = new Error('File not found');
    err.statusCode = 404;
    throw err;
  }
  return asset;
}

async function resolveCourseContext(asset) {
  if (asset.courseId) {
    return Course.findById(asset.courseId);
  }
  if (asset.assignmentId) {
    return resolveCourseForAssignment(asset.assignmentId);
  }
  if (asset.submissionId) {
    const sub = await Submission.findById(asset.submissionId).select('assignment').lean();
    if (sub?.assignment) return resolveCourseForAssignment(sub.assignment);
  }
  return null;
}

/** Handed in by this student, or by the team they are in: a team shares its work, its mark and its feedback. */
async function isOwnOrTeamSubmission(user, sub) {
  if (String(sub.student) === String(user._id)) return true;
  if (!sub.group) return false;
  const Group = require('../models/Group');
  return Boolean(await Group.exists({ _id: sub.group, members: user._id }));
}

/**
 * True when the user is an active peer-review assessor for this submission.
 * Used only for read access (preview/download/stream/metadata) — not annotate.
 */
async function isAssignedPeerReviewerForSubmission(userId, submissionId, assignmentId) {
  if (!userId || !submissionId) return false;
  try {
    const PeerReviewAllocation = require('../models/peerReviewAllocation.model');
    const filter = {
      assessor: userId,
      submission: submissionId,
      deletedAt: null,
    };
    if (assignmentId) filter.assignment = assignmentId;
    const row = await PeerReviewAllocation.findOne(filter).select('_id').lean();
    return Boolean(row);
  } catch {
    return false;
  }
}

/**
 * Institutional access decision for FileAsset download/stream/metadata.
 */
async function assertCanAccessFileAsset(user, fileAssetId, { ip, requestId, rootAccountId } = {}) {
  const asset = await loadFileAsset(fileAssetId);

  const tenantId = rootAccountId || user?.rootAccountId;
  if (
    tenantId &&
    asset.rootAccountId &&
    String(asset.rootAccountId) !== String(tenantId) &&
    permissionRole(user) !== 'platform_admin'
  ) {
    throw accessDenied('File belongs to a different institution');
  }

  if (asset.visibility === 'public') {
    return { asset, course: null };
  }

  if (!user) {
    await ferpaAudit.recordFerpaEvent({
      actorId: null,
      action: 'ferpa_suspicious_access',
      entityType: 'file_asset',
      entityId: fileAssetId,
      ip,
      requestId,
      metadata: { reason: 'unauthenticated_file_access' },
    }).catch(() => {});
    throw accessDenied('Authentication required');
  }

  if (ADMIN_ROLES.has(permissionRole(user))) {
    return { asset, course: await resolveCourseContext(asset) };
  }

  // Uploader can always read their own file. `ownerOnly: false` means others may also
  // access (via course/enrollment rules below) — it must not block the owner.
  if (String(asset.uploadedBy) === String(user._id)) {
    return { asset, course: await resolveCourseContext(asset) };
  }

  const course = await resolveCourseContext(asset);

  if (asset.category === 'profile') {
    if (String(asset.uploadedBy) === String(user._id)) return { asset, course: null };
    return { asset, course: null };
  }

  if (asset.category === 'grade-export' || asset.category === 'transcript') {
    if (REGISTRAR_ROLES.has(permissionRole(user)) || (course && canViewCourseGrades(user, course))) {
      return { asset, course };
    }
    throw accessDenied();
  }

  if (!course) {
    if (asset.category === 'system' && REGISTRAR_ROLES.has(permissionRole(user))) {
      return { asset, course: null };
    }
    throw accessDenied('No course context for file');
  }

  if (asset.accessScope?.instructorOnly) {
    if (!isCourseGradingStaff(user, course)) throw accessDenied();
    return { asset, course };
  }

  if (asset.category === 'submission') {
    const sub = asset.submissionId
      ? await Submission.findById(asset.submissionId).lean()
      : null;
    if (permissionRole(user) === 'student') {
      if (!isEnrolledStudent(user, course)) throw accessDenied();
      if (sub && !(await isOwnOrTeamSubmission(user, sub))) {
        // Peer reviewers need read access to the submission they were assigned to review.
        const allowedAsPeerReviewer = await isAssignedPeerReviewerForSubmission(
          user._id,
          sub._id,
          sub.assignment
        );
        if (allowedAsPeerReviewer) {
          return { asset, course };
        }
        await ferpaAudit.recordFerpaEvent({
          actorId: user._id,
          action: 'ferpa_cross_student_attempt',
          entityType: 'file_asset',
          entityId: fileAssetId,
          ip,
          requestId,
          metadata: { submissionStudent: String(sub.student) },
        }).catch(() => {});
        throw accessDenied('Cannot access another student submission file');
      }
      return { asset, course };
    }
    if (isCourseGradingStaff(user, course) || canViewCourseGrades(user, course)) {
      // Course grading staff may read submission files for students in this course.
      // Do not use canAccessStudentRecord here — that helper only allows self-access
      // for non-admin roles, so it incorrectly 403s every teacher/TA.
      return { asset, course };
    }
    throw accessDenied();
  }

  if (asset.category === 'feedback') {
    const sub = asset.submissionId
      ? await Submission.findById(asset.submissionId).lean()
      : null;
    if (permissionRole(user) === 'student') {
      if (!isEnrolledStudent(user, course)) throw accessDenied();
      if (sub && !(await isOwnOrTeamSubmission(user, sub))) {
        throw accessDenied('Cannot access another student feedback file');
      }
      if (sub) {
        const gradeReleaseService = require('./gradeRelease.service');
        const assignment = await Assignment.findById(sub.assignment)
          .select('gradeReleaseMode defaultGradeHidden showCorrectAnswers showStudentAnswers')
          .lean();
        const visibility = gradeReleaseService.resolveStudentGradeVisibility(sub, assignment);
        if (!visibility.feedbackVisible) {
          throw accessDenied('Feedback not yet released');
        }
      }
      return { asset, course };
    }
    if (isCourseGradingStaff(user, course) || canViewCourseGrades(user, course)) {
      // Same as submission: instructors/TAs need course-scoped access while grading.
      return { asset, course };
    }
    throw accessDenied();
  }

  if (asset.category === 'assignment' || asset.category === 'syllabus' || asset.category === 'page' || asset.category === 'announcement') {
    if (permissionRole(user) === 'student') {
      if (!isEnrolledStudent(user, course)) throw accessDenied();
      return { asset, course };
    }
    if (isCourseGradingStaff(user, course) || REGISTRAR_ROLES.has(permissionRole(user))) {
      return { asset, course };
    }
    throw accessDenied();
  }

  if (asset.accessScope?.enrolledOnly && permissionRole(user) === 'student') {
    if (!isEnrolledStudent(user, course)) throw accessDenied();
    return { asset, course };
  }

  if (isCourseGradingStaff(user, course) || isEnrolledStudent(user, course)) {
    return { asset, course };
  }

  await ferpaAudit.recordFerpaEvent({
    actorId: user._id,
    action: 'ferpa_suspicious_access',
    entityType: 'file_asset',
    entityId: fileAssetId,
    ip,
    requestId,
    metadata: { category: asset.category, courseId: String(course._id) },
  }).catch(() => {});

  throw accessDenied();
}

function createFileDownloadToken(fileAssetId, userId, options = {}) {
  const secret = process.env.FILE_DOWNLOAD_SECRET || process.env.JOB_DOWNLOAD_SECRET || process.env.JWT_SECRET || 'file-download-secret';
  const ttlMs = options.ttlSeconds
    ? options.ttlSeconds * 1000
    : parseInt(process.env.FILE_DOWNLOAD_TTL_MS || `${60 * 60 * 1000}`, 10);
  const expiresAt = Date.now() + ttlMs;
  const rootAccountId = options.rootAccountId ? String(options.rootAccountId) : '';
  const payload = `${fileAssetId}|${userId}|${expiresAt}|${rootAccountId}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return {
    token: Buffer.from(`${payload}|${sig}`).toString('base64url'),
    expiresAt: new Date(expiresAt),
  };
}

function verifyFileDownloadToken(fileAssetId, userId, token, { rootAccountId } = {}) {
  const secret = process.env.FILE_DOWNLOAD_SECRET || process.env.JOB_DOWNLOAD_SECRET || process.env.JWT_SECRET || 'file-download-secret';
  try {
    if (typeof token !== 'string' || !token || !/^[A-Za-z0-9_-]+$/.test(token)) {
      return false;
    }
    const decoded = Buffer.from(token, 'base64url').toString('utf8');
    // Reject non-canonical encodings (e.g. padded/ignored junk that still decodes)
    if (Buffer.from(decoded, 'utf8').toString('base64url') !== token) {
      return false;
    }
    const parts = decoded.split('|');
    // Legacy: fileAssetId|userId|expires|sig
    // Phase 5: fileAssetId|userId|expires|rootAccountId|sig
    if (parts.length === 4) {
      const [payloadAssetId, payloadUserId, expiresAtPart, sig] = parts;
      if (payloadAssetId !== String(fileAssetId)) return false;
      if (payloadUserId !== String(userId)) return false;
      if (Date.now() > Number(expiresAtPart)) return false;
      if (!/^[a-f0-9]{64}$/i.test(sig)) return false;
      const payload = `${payloadAssetId}|${payloadUserId}|${expiresAtPart}`;
      const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
      return crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'));
    }
    if (parts.length !== 5) return false;
    const [payloadAssetId, payloadUserId, expiresAtPart, payloadRoot, sig] = parts;
    if (payloadAssetId !== String(fileAssetId)) return false;
    if (payloadUserId !== String(userId)) return false;
    if (Date.now() > Number(expiresAtPart)) return false;
    if (rootAccountId && payloadRoot && String(rootAccountId) !== payloadRoot) return false;
    if (!/^[a-f0-9]{64}$/i.test(sig)) return false;
    const payload = `${payloadAssetId}|${payloadUserId}|${expiresAtPart}|${payloadRoot}`;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    return false;
  }
}

module.exports = {
  loadFileAsset,
  resolveCourseContext,
  isAssignedPeerReviewerForSubmission,
  isOwnOrTeamSubmission,
  assertCanAccessFileAsset,
  createFileDownloadToken,
  verifyFileDownloadToken,
};
