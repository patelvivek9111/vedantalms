const { permissionRole } = require('../../utils/roles');
const crypto = require('crypto');
const fileAccessService = require('../fileAccess.service');
const { canAnnotateAsset } = require('./permissions.service');
const { isPdfAsset, isOfficeAsset, isConvertibleAsset } = require('./convert.service');
const sessionStore = require('./sessionStore');

const SESSION_TTL_MS = sessionStore.SESSION_TTL_SECONDS * 1000;

function toPublicSession(session) {
  const submissionId = session.submissionId ? String(session.submissionId) : null;
  const enrollmentType = session.enrollmentType || 'user';
  const canAttachFeedback = Boolean(
    submissionId &&
      enrollmentType !== 'student' &&
      Boolean(session.enableAnnotations)
  );
  return {
    id: session.id,
    fileAssetId: String(session.fileAssetId),
    submissionId,
    attempt: session.attempt,
    enableAnnotations: Boolean(session.enableAnnotations),
    canAttachFeedback,
    enrollmentType,
    originalName: session.originalName,
    mimeType: session.mimeType,
    sourceMimeType: session.sourceMimeType || session.mimeType,
    converted: Boolean(session.converted),
    expiresAt: new Date(session.expiresAt).toISOString(),
    documentPath: `/api/docviewer/sessions/${session.id}/document`,
    downloadPath: `/api/docviewer/sessions/${session.id}/download.pdf`,
  };
}

/**
 * Create a short-lived DocViewer session after FileAsset ACL check.
 */
async function createSession(user, body = {}, { ip, requestId, rootAccountId } = {}) {
  const fileAssetId = body.fileAssetId || body.attachmentId;
  if (!fileAssetId) {
    const err = new Error('fileAssetId is required');
    err.statusCode = 400;
    throw err;
  }

  const { asset, course } = await fileAccessService.assertCanAccessFileAsset(user, fileAssetId, {
    ip,
    requestId,
    rootAccountId: rootAccountId || user?.rootAccountId,
  });

  if (!isConvertibleAsset(asset)) {
    const err = new Error('DocViewer supports PDF and Office (DOCX/PPTX/XLSX) files only');
    err.statusCode = 415;
    throw err;
  }

  const resolvedCourse = course || (await fileAccessService.resolveCourseContext(asset));
  const submissionId = body.submissionId
    ? String(body.submissionId)
    : asset.submissionId
      ? String(asset.submissionId)
      : null;
  const attemptRaw = body.attempt;
  const attempt =
    attemptRaw == null || attemptRaw === ''
      ? 1
      : Math.max(1, Number(attemptRaw) || 1);
  const enableAnnotations = await canAnnotateAsset(user, asset, resolvedCourse, {
    submissionId,
    attempt,
  });
  const converted = isOfficeAsset(asset);

  const id = crypto.randomUUID();
  const session = {
    id,
    userId: String(user._id),
    rootAccountId: String(rootAccountId || user.rootAccountId || asset.rootAccountId || ''),
    fileAssetId: String(asset._id),
    submissionId,
    attempt,
    enableAnnotations,
    enrollmentType: body.enrollmentType || user.role || 'user',
    originalName: asset.originalName,
    mimeType: 'application/pdf',
    sourceMimeType: asset.mimeType || (isPdfAsset(asset) ? 'application/pdf' : 'application/octet-stream'),
    converted,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
  };

  await sessionStore.setSession(id, session);
  return toPublicSession(session);
}

async function getSessionForUser(sessionId, user) {
  const session = await sessionStore.getSession(String(sessionId));
  if (!session) {
    const err = new Error('DocViewer session not found or expired');
    err.statusCode = 404;
    throw err;
  }
  if (String(session.userId) !== String(user._id) && permissionRole(user) !== 'platform_admin') {
    const err = new Error('DocViewer session does not belong to this user');
    err.statusCode = 403;
    throw err;
  }
  if (Number(session.expiresAt) <= Date.now()) {
    await sessionStore.deleteSession(session.id);
    const err = new Error('DocViewer session not found or expired');
    err.statusCode = 404;
    throw err;
  }
  return session;
}

async function getSession(user, sessionId) {
  const session = await getSessionForUser(sessionId, user);
  return toPublicSession(session);
}

/**
 * Re-check ACL then return the bound FileAsset for document streaming.
 */
async function loadSessionAsset(user, sessionId, { ip, requestId } = {}) {
  const session = await getSessionForUser(sessionId, user);
  const { asset } = await fileAccessService.assertCanAccessFileAsset(user, session.fileAssetId, {
    ip,
    requestId,
    rootAccountId: session.rootAccountId || user.rootAccountId,
  });
  return { session, asset };
}

/** Test helper — clear in-memory session fallback. */
function _resetSessionsForTests() {
  sessionStore._resetSessionsForTests();
}

module.exports = {
  SESSION_TTL_MS,
  isPdfAsset,
  isOfficeAsset,
  isConvertibleAsset,
  createSession,
  getSession,
  getSessionForUser,
  loadSessionAsset,
  toPublicSession,
  _resetSessionsForTests,
};
