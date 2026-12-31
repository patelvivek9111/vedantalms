const { permissionRole } = require('../../utils/roles');
const crypto = require('crypto');
const DocumentAnnotation = require('../../models/documentAnnotation.model');
const Submission = require('../../models/Submission');
const Assignment = require('../../models/Assignment');
const { resolveStudentGradeVisibility } = require('../gradeRelease.service');
const sessionService = require('./session.service');
const permissions = require('./permissions.service');
const {
  assertSupportedType,
  normalizeGeometry,
  normalizeColor,
} = require('./geometry.service');
const { ADMIN_ROLES } = require('../../middleware/academicPermissions');

function scopeFilter(session) {
  return {
    fileAsset: session.fileAssetId,
    attempt: session.attempt,
    submission: session.submissionId || null,
    deletedAt: null,
  };
}

function toPublic(doc) {
  if (!doc) return null;
  const o = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: o.uuid,
    uuid: o.uuid,
    type: o.type,
    page: o.page,
    color: o.color,
    geometry: o.geometry,
    text: o.text || '',
    comments: (o.comments || []).map((c) => ({
      id: c.uuid,
      uuid: c.uuid,
      authorId: c.author ? String(c.author) : null,
      body: c.body || '',
      createdAt: c.createdAt,
    })),
    submissionId: o.submission ? String(o.submission) : null,
    attempt: o.attempt,
    fileAssetId: o.fileAsset ? String(o.fileAsset) : null,
    createdBy: o.createdBy ? String(o.createdBy) : null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

async function loadSessionContext(user, sessionId, { ip, requestId } = {}) {
  const { session, asset } = await sessionService.loadSessionAsset(user, sessionId, {
    ip,
    requestId,
  });
  return { session, asset };
}

/** A teacher's marks on the page reach the student together with the grade, never before it. */
async function marksReleased(submissionId) {
  if (!submissionId) return true;
  const submission = await Submission.findById(submissionId).lean();
  if (!submission) return true;
  const assignment = await Assignment.findById(submission.assignment)
    .select('gradeReleaseMode defaultGradeHidden showCorrectAnswers showStudentAnswers')
    .lean();
  return resolveStudentGradeVisibility(submission, assignment).scoreVisible;
}

async function listAnnotations(user, sessionId, opts = {}) {
  const { session } = await loadSessionContext(user, sessionId, opts);
  await permissions.assertCanReadAnnotations(user, session.fileAssetId, {
    submissionId: session.submissionId,
    ip: opts.ip,
    requestId: opts.requestId,
    rootAccountId: session.rootAccountId || user.rootAccountId,
  });

  const rows = await DocumentAnnotation.find(scopeFilter(session)).sort({ createdAt: 1 }).lean();
  if (rows.length && permissionRole(user) === 'student' && !(await marksReleased(session.submissionId))) {
    return rows.filter((row) => String(row.createdBy) === String(user._id)).map(toPublic);
  }
  return rows.map(toPublic);
}

async function createAnnotation(user, sessionId, body = {}, opts = {}) {
  const { session } = await loadSessionContext(user, sessionId, opts);
  await permissions.assertCanAnnotate(user, session.fileAssetId, {
    ip: opts.ip,
    requestId: opts.requestId,
    rootAccountId: session.rootAccountId || user.rootAccountId,
    submissionId: session.submissionId,
  });
  if (!session.enableAnnotations) {
    const err = new Error('Annotations are not enabled for this session');
    err.statusCode = 403;
    throw err;
  }

  const type = String(body.type || '').toLowerCase();
  assertSupportedType(type);
  const geometry = normalizeGeometry(type, body.geometry || {});
  const color = normalizeColor(body.color);
  const page = Math.max(1, Number(body.page) || 1);
  const uuid = body.uuid || body.id || crypto.randomUUID();
  const text = body.text != null ? String(body.text) : '';

  if (type === 'freetext' && !text.trim()) {
    const err = new Error('freetext annotations require text');
    err.statusCode = 400;
    throw err;
  }

  const doc = await DocumentAnnotation.create({
    uuid,
    submission: session.submissionId || null,
    attempt: session.attempt,
    fileAsset: session.fileAssetId,
    type,
    page,
    color,
    geometry,
    text,
    comments: [],
    createdBy: user._id,
    updatedBy: user._id,
    rootAccountId: session.rootAccountId || user.rootAccountId,
  });

  return toPublic(doc);
}

async function findActiveAnnotation(session, aid) {
  const doc = await DocumentAnnotation.findOne({
    ...scopeFilter(session),
    uuid: String(aid),
  });
  if (!doc) {
    const err = new Error('Annotation not found');
    err.statusCode = 404;
    throw err;
  }
  return doc;
}

async function updateAnnotation(user, sessionId, aid, body = {}, opts = {}) {
  const { session } = await loadSessionContext(user, sessionId, opts);
  await permissions.assertCanAnnotate(user, session.fileAssetId, {
    ip: opts.ip,
    requestId: opts.requestId,
    rootAccountId: session.rootAccountId || user.rootAccountId,
    submissionId: session.submissionId,
  });

  const doc = await findActiveAnnotation(session, aid);
  if (body.geometry != null) {
    doc.geometry = normalizeGeometry(doc.type, body.geometry);
  }
  if (body.color != null) doc.color = normalizeColor(body.color);
  if (body.text != null) doc.text = String(body.text);
  if (body.page != null) doc.page = Math.max(1, Number(body.page) || doc.page);
  doc.updatedBy = user._id;
  await doc.save();
  return toPublic(doc);
}

async function softDeleteAnnotation(user, sessionId, aid, opts = {}) {
  const { session } = await loadSessionContext(user, sessionId, opts);
  await permissions.assertCanAnnotate(user, session.fileAssetId, {
    ip: opts.ip,
    requestId: opts.requestId,
    rootAccountId: session.rootAccountId || user.rootAccountId,
    submissionId: session.submissionId,
  });

  const doc = await findActiveAnnotation(session, aid);
  doc.deletedAt = new Date();
  doc.updatedBy = user._id;
  await doc.save();
  return { id: doc.uuid, deleted: true };
}

async function addComment(user, sessionId, aid, body = {}, opts = {}) {
  const { session } = await loadSessionContext(user, sessionId, opts);
  // Students may reply; geometry create stays staff-only via assertCanAnnotate elsewhere.
  await permissions.assertCanComment(user, session.fileAssetId, {
    submissionId: session.submissionId,
    ip: opts.ip,
    requestId: opts.requestId,
    rootAccountId: session.rootAccountId || user.rootAccountId,
  });

  const text = String(body.body || body.text || '').trim();
  if (!text) {
    const err = new Error('Comment body is required');
    err.statusCode = 400;
    throw err;
  }

  const doc = await findActiveAnnotation(session, aid);
  const comment = {
    uuid: body.uuid || crypto.randomUUID(),
    author: user._id,
    body: text,
    createdAt: new Date(),
  };
  doc.comments.push(comment);
  doc.updatedBy = user._id;
  await doc.save();
  return toPublic(doc);
}

function canEditComment(user, comment) {
  if (!user || !comment) return false;
  if (permissionRole(user) === 'platform_admin' || ADMIN_ROLES.has(permissionRole(user))) return true;
  if (String(comment.author) === String(user._id)) return true;
  // Grading staff may edit any comment on marks they can annotate — checked by caller context
  return false;
}

async function updateComment(user, sessionId, aid, cid, body = {}, opts = {}) {
  const { session } = await loadSessionContext(user, sessionId, opts);
  await permissions.assertCanComment(user, session.fileAssetId, {
    submissionId: session.submissionId,
    ip: opts.ip,
    requestId: opts.requestId,
    rootAccountId: session.rootAccountId || user.rootAccountId,
  });

  const text = String(body.body || body.text || '').trim();
  if (!text) {
    const err = new Error('Comment body is required');
    err.statusCode = 400;
    throw err;
  }

  const doc = await findActiveAnnotation(session, aid);
  const comment = (doc.comments || []).find((c) => String(c.uuid) === String(cid));
  if (!comment) {
    const err = new Error('Comment not found');
    err.statusCode = 404;
    throw err;
  }

  const staffOk = await permissions
    .assertCanAnnotate(user, session.fileAssetId, {
      ip: opts.ip,
      requestId: opts.requestId,
      rootAccountId: session.rootAccountId || user.rootAccountId,
    })
    .then(() => true)
    .catch(() => false);

  if (!canEditComment(user, comment) && !staffOk) {
    const err = new Error('Not allowed to edit this comment');
    err.statusCode = 403;
    throw err;
  }

  comment.body = text;
  doc.updatedBy = user._id;
  await doc.save();
  return toPublic(doc);
}

module.exports = {
  toPublic,
  listAnnotations,
  createAnnotation,
  updateAnnotation,
  softDeleteAnnotation,
  addComment,
  updateComment,
};
