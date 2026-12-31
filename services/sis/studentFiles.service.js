/**
 * A student's papers (birth certificate, TC, Aadhaar and others), their photo, the change
 * history of the record, and brothers and sisters at the school.
 *
 * Who: the Office and the school admin manage papers, the photo and see the history.
 * The photo is also shown to the student's own teachers, the student and their parents.
 * Scanned papers are only for the Office and the admin. Files are stored by the normal file
 * store but never served by the generic file route to anyone else (category "system").
 */
const { compareClasses } = require('../../utils/classOrder');
const mongoose = require('mongoose');
const StudentRecord = require('../../models/sis/studentRecord.model');
const StudentDocument = require('../../models/sis/studentDocument.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const Guardian = require('../../models/sis/guardian.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const FileAsset = require('../../models/fileAsset.model');
const SystemAuditEvent = require('../../models/systemAuditEvent.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const PHOTO_MAX = 2 * 1024 * 1024;
const DOC_MAX = 8 * 1024 * 1024;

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
const role = (ctx) => permissionRole(ctx.user);
const isOffice = (ctx) => ['admin', 'registrar'].includes(role(ctx));
function asOffice(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  if (!isOffice(ctx)) throw httpError(403, 'Only the Office or the school admin can see student papers');
  return oid(ctx.tenantId, 'institution');
}
function audit(ctx, tenantId, studentId, action, after = {}, severity = 'info') {
  // Logged against the student so it shows in the record's history.
  return recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.student', entityId: studentId, action, after, severity, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
}
async function studentOr404(tenantId, id) {
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: oid(id, 'student') }).lean();
  if (!s) throw httpError(404, 'Student not found');
  return s;
}
function removeQuietly(fileAssetId, user, ctx) {
  if (!fileAssetId) return Promise.resolve();
  return require('../fileAsset.service')
    .deleteFileAsset(String(fileAssetId), user, { ip: ctx.ip, requestId: ctx.requestId })
    .catch((err) => console.error('Student file clean-up failed:', err.message));
}
function checkFile(file, types, max, what) {
  if (!file) return;
  const size = file.size || file.buffer?.length || 0;
  if (!types.includes(String(file.mimetype || '').toLowerCase())) throw httpError(400, `${what} must be ${types.map((t) => t.split('/')[1].toUpperCase()).join(', ')}`);
  if (size > max) throw httpError(400, `${what} is too large (at most ${Math.round(max / 1024 / 1024)} MB)`);
}
async function store(ctx, file) {
  const asset = await require('../fileAsset.service').createFileAsset({
    file,
    uploadedBy: ctx.user,
    category: 'system',
    visibility: 'private',
    accessScope: { ownerOnly: true },
    skipLifecycleCheck: true,
    metadata: { ip: ctx.ip, requestId: ctx.requestId, purpose: 'sis.student' },
  });
  return asset;
}

// ═════════ Papers ═════════

async function listDocuments(ctx, studentId) {
  const tenantId = asOffice(ctx);
  const s = await studentOr404(tenantId, studentId);
  const rows = await StudentDocument.find({ rootAccountId: tenantId, studentId: s._id }).sort({ type: 1, createdAt: 1 }).lean();
  return { types: StudentDocument.DOCUMENT_TYPES, documents: rows };
}

async function addDocument(ctx, studentId, body = {}, file = null) {
  const tenantId = asOffice(ctx);
  const s = await studentOr404(tenantId, studentId);
  if (!StudentDocument.DOCUMENT_TYPES.includes(body.type)) throw httpError(400, 'Choose what this paper is');
  checkFile(file, DOC_TYPES, DOC_MAX, 'The scan');
  const status = ['pending', 'received', 'verified'].includes(body.status) ? body.status : 'received';
  let asset = null;
  if (file) asset = await store(ctx, file);
  // One record per type (except "Other"): a new scan replaces the old one.
  const existing = body.type !== 'Other' ? await StudentDocument.findOne({ rootAccountId: tenantId, studentId: s._id, type: body.type }) : null;
  let doc;
  if (existing) {
    const old = existing.fileAssetId;
    existing.set({ status, note: String(body.note ?? existing.note).slice(0, 300), updatedBy: ctx.actorId, ...(asset ? { fileAssetId: asset._id, fileName: asset.originalName, fileSize: asset.size, mimeType: asset.mimeType } : {}) });
    doc = await existing.save();
    if (asset && old) await removeQuietly(old, ctx.user, ctx);
  } else {
    doc = await StudentDocument.create({
      rootAccountId: tenantId,
      accountId: tenantId,
      studentId: s._id,
      type: body.type,
      label: String(body.label || '').slice(0, 120),
      status,
      note: String(body.note || '').slice(0, 300),
      ...(asset ? { fileAssetId: asset._id, fileName: asset.originalName, fileSize: asset.size, mimeType: asset.mimeType } : {}),
      addedBy: ctx.actorId,
      updatedBy: ctx.actorId,
    });
  }
  await audit(ctx, tenantId, s._id, 'sis.student.document_saved', { type: body.type, status, scanned: Boolean(asset) });
  return doc.toObject();
}

/** Admission paper types under the names used on the student record. A photo has no type of its own there. */
const ADMISSION_PAPERS = {
  birth_certificate: 'Birth certificate',
  address_proof: 'Address proof',
  transfer_certificate: 'Transfer certificate',
  previous_report_card: 'Previous report card',
  aadhaar: 'Aadhaar card',
  caste_certificate: 'Caste certificate',
  income_certificate: 'Income certificate',
  disability_certificate: 'Disability certificate',
  medical_certificate: 'Medical certificate',
};

/** Copy the papers of an admission application onto the new student record, with what has come in so far. */
async function copyFromAdmission(ctx, tenantId, studentId, papers = []) {
  if (!papers.length) return 0;
  const assets = await FileAsset.find({ _id: { $in: papers.map((p) => p.fileAssetId).filter(Boolean) } }).select('originalName size mimeType').lean();
  const assetById = new Map(assets.map((a) => [String(a._id), a]));
  await StudentDocument.insertMany(
    papers.map((p) => {
      const type = ADMISSION_PAPERS[p.type] || 'Other';
      const label = p.type === 'photo' ? 'Photo' : '';
      const asset = assetById.get(String(p.fileAssetId || ''));
      return {
        rootAccountId: tenantId,
        accountId: tenantId,
        studentId,
        type,
        label,
        // A paper the school turned down still has to come in again.
        status: ['received', 'verified'].includes(p.status) ? p.status : 'pending',
        note: [label, p.status === 'rejected' ? 'Not accepted at admission' : '', p.note].filter(Boolean).join('. ').slice(0, 300),
        ...(asset ? { fileAssetId: asset._id, fileName: asset.originalName, fileSize: asset.size, mimeType: asset.mimeType } : {}),
        addedBy: ctx.actorId,
        updatedBy: ctx.actorId,
      };
    })
  );
  await audit(ctx, tenantId, studentId, 'sis.student.document_saved', { type: 'Papers from admission', count: papers.length });
  return papers.length;
}

async function updateDocument(ctx, docId, body = {}) {
  const tenantId = asOffice(ctx);
  const d = await StudentDocument.findOne({ rootAccountId: tenantId, _id: oid(docId, 'paper') });
  if (!d) throw httpError(404, 'Paper not found');
  if (body.status !== undefined) {
    if (!['pending', 'received', 'verified'].includes(body.status)) throw httpError(400, 'Status is pending, received or verified');
    d.status = body.status;
  }
  if (body.note !== undefined) d.note = String(body.note).slice(0, 300);
  d.updatedBy = ctx.actorId;
  await d.save();
  await audit(ctx, tenantId, d.studentId, 'sis.student.document_saved', { type: d.type, status: d.status });
  return d.toObject();
}

async function removeDocument(ctx, docId) {
  const tenantId = asOffice(ctx);
  const d = await StudentDocument.findOneAndDelete({ rootAccountId: tenantId, _id: oid(docId, 'paper') }).lean();
  if (!d) throw httpError(404, 'Paper not found');
  await removeQuietly(d.fileAssetId, ctx.user, ctx);
  await audit(ctx, tenantId, d.studentId, 'sis.student.document_removed', { type: d.type }, 'warning');
  return { removed: true };
}

/** The scanned copy, for the Office and the admin. Returns the file asset for the route to stream. */
async function documentFile(ctx, docId) {
  const tenantId = asOffice(ctx);
  const d = await StudentDocument.findOne({ rootAccountId: tenantId, _id: oid(docId, 'paper') }).lean();
  if (!d || !d.fileAssetId) throw httpError(404, 'No scan for this paper');
  const asset = await FileAsset.findOne({ _id: d.fileAssetId, rootAccountId: tenantId }).lean();
  if (!asset) throw httpError(404, 'The scan is missing');
  await audit(ctx, tenantId, d.studentId, 'sis.student.document_viewed', { type: d.type });
  return asset;
}

// ═════════ Photo ═════════

async function setPhoto(ctx, studentId, file) {
  const tenantId = asOffice(ctx);
  if (!file) throw httpError(400, 'Choose a photo');
  checkFile(file, PHOTO_TYPES, PHOTO_MAX, 'The photo');
  const s = await studentOr404(tenantId, studentId);
  const asset = await store(ctx, file);
  await StudentRecord.updateOne({ rootAccountId: tenantId, _id: s._id }, { $set: { photoFileId: asset._id, updatedBy: ctx.actorId } });
  if (s.photoFileId) await removeQuietly(s.photoFileId, ctx.user, ctx);
  await audit(ctx, tenantId, s._id, 'sis.student.photo_changed', {});
  return { photoFileId: asset._id };
}

async function removePhoto(ctx, studentId) {
  const tenantId = asOffice(ctx);
  const s = await studentOr404(tenantId, studentId);
  await StudentRecord.updateOne({ rootAccountId: tenantId, _id: s._id }, { $set: { photoFileId: null, updatedBy: ctx.actorId } });
  await removeQuietly(s.photoFileId, ctx.user, ctx);
  await audit(ctx, tenantId, s._id, 'sis.student.photo_removed', {});
  return { photoFileId: null };
}

/** Office, admin, the student's own teachers, the student and their parents. */
async function canSeePhoto(ctx, tenantId, s) {
  const r = role(ctx);
  if (isOffice(ctx)) return true;
  if (r === 'student') return s.userId && String(s.userId) === String(ctx.actorId);
  if (r === 'parent') {
    const g = await Guardian.findOne({ rootAccountId: tenantId, userId: ctx.actorId }).select('_id').lean();
    return Boolean(g && (await GuardianLink.exists({ rootAccountId: tenantId, guardianId: g._id, studentId: s._id, canViewRecords: { $ne: false } })));
  }
  if (r === 'teacher' || r === 'teaching_assistant') {
    const classes = await ClassGroup.find({ rootAccountId: tenantId, classLevel: s.classLevel, section: String(s.section || '').toUpperCase(), active: true }).select('_id classTeacherId').lean();
    if (classes.some((c) => String(c.classTeacherId || '') === String(ctx.actorId))) return true;
    return Boolean(classes.length && (await ClassSubject.exists({ rootAccountId: tenantId, classGroupId: { $in: classes.map((c) => c._id) }, teacherId: ctx.actorId })));
  }
  return false;
}

async function photoFile(ctx, studentId) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  const tenantId = oid(ctx.tenantId, 'institution');
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: oid(studentId, 'student') }).select('photoFileId userId classLevel section').lean();
  // Same answer whether the student does not exist or may not be seen.
  if (!s || !(await canSeePhoto(ctx, tenantId, s))) throw httpError(404, 'No photo');
  if (!s.photoFileId) throw httpError(404, 'No photo');
  const asset = await FileAsset.findOne({ _id: s.photoFileId, rootAccountId: tenantId }).lean();
  if (!asset) throw httpError(404, 'No photo');
  return asset;
}

// ═════════ History ═════════

const SKIP = new Set(['_id', 'updatedAt', 'createdAt', 'updatedBy', 'createdBy', 'rootAccountId', 'accountId', '__v']);
const LABELS = {
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  admissionNumber: 'Admission number',
  classLevel: 'Class',
  section: 'Section',
  rollNumber: 'Roll number',
  status: 'Status',
  dateOfBirth: 'Date of birth',
  gender: 'Gender',
  medical: 'Medical notes',
  userId: 'Student login',
  photoFileId: 'Photo',
};
const ACTION_TEXT = {
  'sis.student.created': 'Record created',
  'sis.student.updated': 'Details changed',
  'sis.student.document_saved': 'Paper saved',
  'sis.student.document_removed': 'Paper removed',
  'sis.student.document_viewed': 'Scan opened',
  'sis.student.photo_changed': 'Photo changed',
  'sis.student.photo_removed': 'Photo removed',
  'sis.guardian.linked': 'Parent or guardian added',
  'sis.guardian.unlinked': 'Parent or guardian removed',
  'sis.guardian_link.updated': 'Parent or guardian details changed',
};
const show = (v) => {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(0, 10);
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 120);
  return String(v).slice(0, 120);
};
function diff(before, after) {
  if (!before || !after) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out = [];
  for (const k of keys) {
    if (SKIP.has(k)) continue;
    const a = show(before[k]);
    const b = show(after[k]);
    if (a !== b) out.push(k === 'medical' ? { field: LABELS.medical, from: '', to: '(changed)' } : { field: LABELS[k] || k, from: a, to: b });
  }
  return out;
}

/** Every change to the record, newest first: who, when, and what changed from what. */
async function history(ctx, studentId, { limit = 200 } = {}) {
  const tenantId = asOffice(ctx);
  const s = await studentOr404(tenantId, studentId);
  const linkIds = (await GuardianLink.find({ rootAccountId: tenantId, studentId: s._id }).select('_id').lean()).map((l) => String(l._id));
  const events = await SystemAuditEvent.find({
    rootAccountId: tenantId,
    $or: [
      { entityType: 'sis.student', entityId: String(s._id) },
      { entityType: 'sis.guardian_link', $or: [{ entityId: { $in: linkIds } }, { 'before.studentId': s._id }, { 'after.studentId': s._id }] },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(Math.min(500, Number(limit) || 200))
    .lean();
  const User = require('../../models/user.model');
  const users = new Map((await User.find({ _id: { $in: [...new Set(events.map((e) => String(e.actor)))] } }).select('firstName lastName role').setOptions({ skipTenantScope: true }).lean()).map((u) => [String(u._id), u]));
  return events.map((e) => {
    const u = users.get(String(e.actor));
    const changes = e.action === 'sis.student.updated' ? diff(e.before, e.after) : [];
    return {
      at: e.createdAt,
      by: u ? `${u.firstName || ''} ${u.lastName || ''}`.trim() : 'Unknown',
      action: e.action,
      text: ACTION_TEXT[e.action] || e.action,
      changes,
      detail: e.action.startsWith('sis.student.document') ? [e.after?.type, e.after?.status].filter(Boolean).join(': ') : '',
    };
  }).filter((x) => x.action !== 'sis.student.updated' || x.changes.length);
}

// ═════════ Siblings ═════════

/** Brothers and sisters: other students who share a parent or guardian with this one. */
async function siblings(ctx, studentId) {
  const tenantId = asOffice(ctx);
  const s = await studentOr404(tenantId, studentId);
  const mine = await GuardianLink.find({ rootAccountId: tenantId, studentId: s._id }).select('guardianId relationship').lean();
  if (!mine.length) return [];
  const links = await GuardianLink.find({ rootAccountId: tenantId, guardianId: { $in: mine.map((m) => m.guardianId) }, studentId: { $ne: s._id } }).select('studentId guardianId').lean();
  const ids = [...new Set(links.map((l) => String(l.studentId)))];
  const [students, guardians] = await Promise.all([
    StudentRecord.find({ rootAccountId: tenantId, _id: { $in: ids } }).select('admissionNumber firstName lastName classLevel section status').lean(),
    Guardian.find({ rootAccountId: tenantId, _id: { $in: mine.map((m) => m.guardianId) } }).select('firstName lastName').lean(),
  ]);
  const gName = new Map(guardians.map((g) => [String(g._id), [g.firstName, g.lastName].filter(Boolean).join(' ')]));
  return students
    .map((st) => ({ student: st, through: [...new Set(links.filter((l) => String(l.studentId) === String(st._id)).map((l) => gName.get(String(l.guardianId))).filter(Boolean))] }))
    .sort((a, b) => compareClasses(a.student.classLevel, b.student.classLevel));
}

module.exports = { listDocuments, addDocument, copyFromAdmission, updateDocument, removeDocument, documentFile, setPhoto, removePhoto, photoFile, history, siblings, diff };
