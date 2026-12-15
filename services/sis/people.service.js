/**
 * SIS people: student records, guardians, guardian links and consent.
 *
 * Every read and write is pinned to one school (tenantId) on top of the model's own
 * tenant scope, and every write is recorded in the system audit log.
 */
const mongoose = require('mongoose');
const StudentRecord = require('../../models/sis/studentRecord.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const ConsentRecord = require('../../models/sis/consentRecord.model');
const User = require('../../models/user.model');
const { recordAuditEvent } = require('../academicAudit.service');

const STUDENT_FIELDS = [
  'admissionNumber',
  'firstName',
  'middleName',
  'lastName',
  'nameRegional',
  'dateOfBirth',
  'gender',
  'socialCategory',
  'bloodGroup',
  'status',
  'admissionDate',
  'leftDate',
  'classLevel',
  'section',
  'rollNumber',
  'house',
  'programId',
  'ids',
  'contact',
  'address',
  'medical',
  'govt',
  'college',
  'previousSchool',
];
const GUARDIAN_FIELDS = ['firstName', 'lastName', 'phone', 'alternatePhone', 'email', 'occupation', 'preferredLanguage'];
const LINK_FIELDS = [
  'relationship',
  'isPrimary',
  'livesWithStudent',
  'canPickUp',
  'receivesCommunication',
  'canViewRecords',
  'isFeePayer',
  'custodyNote',
];
const NESTED_FIELDS = new Set(['ids', 'contact', 'address', 'medical', 'govt', 'college']);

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

function requireTenant(tenantId) {
  if (!tenantId) throw httpError(400, 'Institution context required');
  return oid(tenantId, 'institution');
}

/** Copy allowed fields; nested groups are merged key by key so a partial edit keeps the rest. */
function pickFields(body, fields, existing = null) {
  const out = {};
  for (const f of fields) {
    if (body[f] === undefined) continue;
    if (NESTED_FIELDS.has(f) && body[f] && typeof body[f] === 'object') {
      const base = existing && existing[f] ? (existing[f].toObject ? existing[f].toObject() : existing[f]) : {};
      out[f] = { ...base, ...body[f] };
    } else {
      out[f] = body[f];
    }
  }
  return out;
}

/** Aadhaar: never keep more than the last four digits, whatever the client sends. */
function normaliseIds(update) {
  if (!update.ids) return;
  const raw = String(update.ids.aadhaar || update.ids.aadhaarLast4 || '').replace(/\D/g, '');
  delete update.ids.aadhaar;
  if (raw) update.ids.aadhaarLast4 = raw.slice(-4);
}

function audit(ctx, entityType, entityId, action, { before = null, after = null, severity = 'info' } = {}) {
  return recordAuditEvent({
    actorId: ctx.actorId,
    entityType,
    entityId,
    action,
    before,
    after,
    severity,
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: ctx.tenantId,
  });
}

function stripMedical(record) {
  if (!record) return record;
  const { medical, ...rest } = record;
  return rest;
}

/** Fields worth keeping in the audit trail (medical notes are logged as changed, not copied). */
function auditView(doc) {
  if (!doc) return null;
  const o = doc.toObject ? doc.toObject() : { ...doc };
  if (o.medical) o.medical = '[restricted]';
  delete o.__v;
  return o;
}

async function findStudentOr404(tenantId, studentId) {
  const student = await StudentRecord.findOne({ _id: oid(studentId, 'student id'), rootAccountId: tenantId });
  if (!student) throw httpError(404, 'Student not found');
  return student;
}

async function assertLoginInSchool(tenantId, userId, expectedRoles) {
  if (userId === undefined) return undefined;
  if (userId === null || userId === '') return null;
  const user = await User.findOne({ _id: oid(userId, 'user id'), rootAccountId: tenantId }).select('_id role').lean();
  if (!user) throw httpError(400, 'Login not found in this school');
  if (expectedRoles && !expectedRoles.includes(user.role)) {
    throw httpError(400, `That login is not a ${expectedRoles.join(' or ')} account`);
  }
  return user._id;
}

function duplicateToHttp(err, message) {
  if (err && err.code === 11000) throw httpError(409, message, 'DUPLICATE');
  throw err;
}

// ——— Students ———

async function listStudents(ctx, query = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const filter = { rootAccountId: tenantId };
  if (query.status) filter.status = String(query.status);
  if (query.classLevel) filter.classLevel = String(query.classLevel);
  if (query.section) filter.section = String(query.section);
  if (query.search) {
    const safe = String(query.search).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(safe, 'i');
    filter.$or = [{ firstName: rx }, { lastName: rx }, { admissionNumber: rx }, { 'ids.apaarId': rx }];
  }
  const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || 50));
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const [rows, total] = await Promise.all([
    StudentRecord.find(filter)
      .select('-medical')
      .sort({ classLevel: 1, section: 1, lastName: 1, firstName: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    StudentRecord.countDocuments(filter),
  ]);
  return { data: rows, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

/** Checked in code as well as by the unique index, so a missing index can never let a duplicate in. */
async function assertAdmissionNumberFree(tenantId, admissionNumber, exceptId = null) {
  if (!admissionNumber) return;
  const filter = { rootAccountId: tenantId, admissionNumber: String(admissionNumber).trim() };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await StudentRecord.exists(filter)) {
    throw httpError(409, 'A student with this admission number already exists', 'DUPLICATE');
  }
}

const hook = (tenantId, event, s) => require('./webhooks.service').emit(tenantId, event, { studentId: String(s._id), admissionNumber: s.admissionNumber, classLevel: s.classLevel, section: s.section, status: s.status });

async function createStudent(ctx, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  await assertAdmissionNumberFree(tenantId, body.admissionNumber);
  const fields = pickFields(body, STUDENT_FIELDS);
  normaliseIds(fields);
  const userId = await assertLoginInSchool(tenantId, body.userId, ['student']);
  let doc;
  try {
    doc = await StudentRecord.create({
      ...fields,
      userId: userId || null,
      rootAccountId: tenantId,
      accountId: tenantId,
      createdBy: ctx.actorId,
      updatedBy: ctx.actorId,
    });
  } catch (err) {
    duplicateToHttp(err, 'A student with this admission number or login already exists');
  }
  await audit(ctx, 'sis.student', doc._id, 'sis.student.created', { after: auditView(doc) });
  hook(tenantId, 'student.created', doc);
  return doc.toObject();
}

async function getStudent(ctx, studentId, { includeMedical = false } = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const student = (await findStudentOr404(tenantId, studentId)).toObject();
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: student._id })
    .populate('guardianId')
    .lean();
  const consents = await ConsentRecord.find({ rootAccountId: tenantId, studentId: student._id })
    .sort({ decidedAt: -1 })
    .lean();
  return {
    student: includeMedical ? student : stripMedical(student),
    guardians: links.map((l) => ({ link: { ...l, guardianId: l.guardianId?._id || l.guardianId }, guardian: l.guardianId })),
    consents,
    currentConsent: currentConsentByPurpose(consents),
  };
}

async function updateStudent(ctx, studentId, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const student = await findStudentOr404(tenantId, studentId);
  const before = auditView(student);
  if (body.admissionNumber !== undefined) await assertAdmissionNumberFree(tenantId, body.admissionNumber, student._id);
  const fields = pickFields(body, STUDENT_FIELDS, student);
  normaliseIds(fields);
  const userId = await assertLoginInSchool(tenantId, body.userId, ['student']);
  if (userId !== undefined) fields.userId = userId;
  student.set({ ...fields, updatedBy: ctx.actorId });
  try {
    await student.save();
  } catch (err) {
    duplicateToHttp(err, 'A student with this admission number or login already exists');
  }
  await audit(ctx, 'sis.student', student._id, 'sis.student.updated', {
    before,
    after: auditView(student),
    severity: body.status && body.status !== before.status ? 'warning' : 'info',
  });
  if (['classLevel', 'section', 'status', 'rollNumber'].some((k) => String(before[k] ?? '') !== String(student[k] ?? ''))) hook(tenantId, 'student.updated', student);
  return student.toObject();
}

// ——— Guardians ———

/** Add a guardian to a student: link an existing guardian (guardianId) or create a new one. */
async function addGuardian(ctx, studentId, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const student = await findStudentOr404(tenantId, studentId);
  let guardian;
  let created = false;
  if (body.guardianId) {
    guardian = await Guardian.findOne({ _id: oid(body.guardianId, 'guardian id'), rootAccountId: tenantId });
    if (!guardian) throw httpError(404, 'Guardian not found');
  } else {
    const fields = pickFields(body.guardian || body, GUARDIAN_FIELDS);
    if (!fields.firstName) throw httpError(400, 'Guardian first name is required');
    const userId = await assertLoginInSchool(tenantId, (body.guardian || body).userId, ['parent']);
    try {
      guardian = await Guardian.create({
        ...fields,
        userId: userId || null,
        rootAccountId: tenantId,
        accountId: tenantId,
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
      });
    } catch (err) {
      duplicateToHttp(err, 'That parent login is already linked to another guardian');
    }
    created = true;
    await audit(ctx, 'sis.guardian', guardian._id, 'sis.guardian.created', { after: auditView(guardian) });
  }
  const linkFields = pickFields(body.link || body, LINK_FIELDS);
  if (!linkFields.relationship) throw httpError(400, 'Relationship is required');
  if (await GuardianLink.exists({ rootAccountId: tenantId, studentId: student._id, guardianId: guardian._id })) {
    throw httpError(409, 'This guardian is already linked to the student', 'DUPLICATE');
  }
  let link;
  try {
    link = await GuardianLink.create({
      ...linkFields,
      studentId: student._id,
      guardianId: guardian._id,
      rootAccountId: tenantId,
      accountId: tenantId,
      createdBy: ctx.actorId,
    });
  } catch (err) {
    duplicateToHttp(err, 'This guardian is already linked to the student');
  }
  if (link.isPrimary) await clearOtherPrimary(tenantId, student._id, link._id);
  await audit(ctx, 'sis.guardian_link', link._id, 'sis.guardian.linked', {
    after: { ...link.toObject(), createdGuardian: created },
  });
  return { guardian: guardian.toObject(), link: link.toObject() };
}

async function clearOtherPrimary(tenantId, studentId, keepLinkId) {
  await GuardianLink.updateMany(
    { rootAccountId: tenantId, studentId, _id: { $ne: keepLinkId }, isPrimary: true },
    { $set: { isPrimary: false } }
  );
}

async function updateGuardian(ctx, guardianId, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const guardian = await Guardian.findOne({ _id: oid(guardianId, 'guardian id'), rootAccountId: tenantId });
  if (!guardian) throw httpError(404, 'Guardian not found');
  const before = auditView(guardian);
  const fields = pickFields(body, GUARDIAN_FIELDS);
  const userId = await assertLoginInSchool(tenantId, body.userId, ['parent']);
  if (userId !== undefined) fields.userId = userId;
  guardian.set({ ...fields, updatedBy: ctx.actorId });
  try {
    await guardian.save();
  } catch (err) {
    duplicateToHttp(err, 'That parent login is already linked to another guardian');
  }
  await audit(ctx, 'sis.guardian', guardian._id, 'sis.guardian.updated', { before, after: auditView(guardian) });
  return guardian.toObject();
}

async function updateGuardianLink(ctx, linkId, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const link = await GuardianLink.findOne({ _id: oid(linkId, 'link id'), rootAccountId: tenantId });
  if (!link) throw httpError(404, 'Guardian link not found');
  const before = link.toObject();
  link.set(pickFields(body, LINK_FIELDS));
  await link.save();
  if (link.isPrimary) await clearOtherPrimary(tenantId, link.studentId, link._id);
  const custodyChanged = (before.custodyNote || '') !== (link.custodyNote || '');
  await audit(ctx, 'sis.guardian_link', link._id, 'sis.guardian_link.updated', {
    before,
    after: link.toObject(),
    severity: custodyChanged || before.canPickUp !== link.canPickUp ? 'warning' : 'info',
  });
  return link.toObject();
}

async function removeGuardianLink(ctx, linkId) {
  const tenantId = requireTenant(ctx.tenantId);
  const link = await GuardianLink.findOne({ _id: oid(linkId, 'link id'), rootAccountId: tenantId });
  if (!link) throw httpError(404, 'Guardian link not found');
  const before = link.toObject();
  await GuardianLink.deleteOne({ _id: link._id, rootAccountId: tenantId });
  await audit(ctx, 'sis.guardian_link', link._id, 'sis.guardian.unlinked', { before, severity: 'warning' });
  return { removed: true };
}

// ——— Consent ———

function currentConsentByPurpose(consents) {
  const latest = {};
  for (const c of consents) {
    const prev = latest[c.purpose];
    if (!prev || new Date(c.decidedAt) > new Date(prev.decidedAt)) latest[c.purpose] = c;
  }
  return Object.fromEntries(Object.entries(latest).map(([k, v]) => [k, v.decision]));
}

async function recordConsent(ctx, studentId, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const student = await findStudentOr404(tenantId, studentId);
  let guardianId = null;
  if (body.guardianId) {
    guardianId = oid(body.guardianId, 'guardian id');
    const linked = await GuardianLink.exists({ rootAccountId: tenantId, studentId: student._id, guardianId });
    if (!linked) throw httpError(400, 'That guardian is not linked to this student');
  }
  const doc = await ConsentRecord.create({
    studentId: student._id,
    guardianId,
    purpose: body.purpose,
    decision: body.decision,
    method: body.method,
    note: body.note,
    decidedAt: body.decidedAt ? new Date(body.decidedAt) : new Date(),
    recordedBy: ctx.actorId,
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  // Keep the APAAR status in step with the APAAR consent decision.
  if (doc.purpose === 'apaar_id' && (doc.decision === 'refused' || doc.decision === 'withdrawn')) {
    if (!student.ids?.apaarId) {
      student.set('ids.apaarStatus', 'refused');
      await student.save();
    }
  }
  await audit(ctx, 'sis.consent', doc._id, `sis.consent.${doc.decision}`, { after: doc.toObject() });
  return doc.toObject();
}

module.exports = {
  listStudents,
  createStudent,
  getStudent,
  updateStudent,
  addGuardian,
  updateGuardian,
  updateGuardianLink,
  removeGuardianLink,
  recordConsent,
  currentConsentByPurpose,
};
