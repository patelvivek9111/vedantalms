/**
 * Admissions: intake cycles with a seat matrix, and applications that move from
 * enquiry to enrolled. Enrolling creates the student record and guardian through
 * the people service, so the student is on the roll the moment they are admitted.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const AdmissionCycle = require('../../models/sis/admissionCycle.model');
const AdmissionApplication = require('../../models/sis/admissionApplication.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const SisCounter = require('../../models/sis/sisCounter.model');
const people = require('./people.service');
const { recordAuditEvent } = require('../academicAudit.service');

const { STAGES } = AdmissionApplication;

/** Where an application may go next. Enrolment has its own action. */
const TRANSITIONS = {
  enquiry: ['applied', 'withdrawn', 'rejected'],
  applied: ['test_scheduled', 'under_review', 'offered', 'waitlisted', 'rejected', 'withdrawn'],
  test_scheduled: ['under_review', 'offered', 'waitlisted', 'rejected', 'withdrawn'],
  under_review: ['offered', 'waitlisted', 'rejected', 'withdrawn'],
  waitlisted: ['offered', 'rejected', 'withdrawn'],
  offered: ['accepted', 'waitlisted', 'withdrawn', 'rejected'],
  accepted: ['withdrawn'],
  enrolled: [],
  rejected: ['under_review'],
  withdrawn: ['enquiry'],
};
/** Stages that hold a seat in the matrix. */
const SEAT_STAGES = ['offered', 'accepted', 'enrolled'];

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

function tenantOf(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  return oid(ctx.tenantId, 'institution');
}

function audit(ctx, entityType, entityId, action, extra = {}) {
  return recordAuditEvent({
    actorId: ctx.actorId,
    entityType,
    entityId,
    action,
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: ctx.tenantId,
    ...extra,
  });
}

// ——— Cycles ———

const CYCLE_FIELDS = [
  'name',
  'academicYear',
  'opensAt',
  'closesAt',
  'isOpen',
  'applicationPrefix',
  'admissionNumberPrefix',
  'seats',
  'requiredDocuments',
  'publicFormEnabled',
  'publicFormIntro',
];

function ensurePublicToken(doc) {
  if (doc.publicFormEnabled && !doc.publicToken) doc.publicToken = crypto.randomBytes(18).toString('base64url');
}

function pick(body, fields) {
  const out = {};
  for (const f of fields) if (body[f] !== undefined) out[f] = body[f];
  return out;
}

function validateRequiredDocuments(list) {
  if (list === undefined) return;
  if (!Array.isArray(list) || list.some((d) => !AdmissionApplication.DOCUMENT_TYPES.includes(d))) {
    throw httpError(400, `Required documents must be from: ${AdmissionApplication.DOCUMENT_TYPES.join(', ')}`);
  }
}

async function listCycles(ctx) {
  const tenantId = tenantOf(ctx);
  return AdmissionCycle.find({ rootAccountId: tenantId }).sort({ createdAt: -1 }).lean();
}

async function createCycle(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  validateRequiredDocuments(body.requiredDocuments);
  if (await AdmissionCycle.exists({ rootAccountId: tenantId, name: String(body.name || '').trim() })) {
    throw httpError(409, 'An admission cycle with this name already exists', 'DUPLICATE');
  }
  const doc = new AdmissionCycle({
    ...pick(body, CYCLE_FIELDS),
    rootAccountId: tenantId,
    accountId: tenantId,
    createdBy: ctx.actorId,
  });
  ensurePublicToken(doc);
  await doc.save();
  await audit(ctx, 'sis.admission_cycle', doc._id, 'sis.admission_cycle.created', { after: doc.toObject() });
  return doc.toObject();
}

async function updateCycle(ctx, cycleId, body = {}) {
  const tenantId = tenantOf(ctx);
  validateRequiredDocuments(body.requiredDocuments);
  const doc = await AdmissionCycle.findOne({ _id: oid(cycleId, 'cycle id'), rootAccountId: tenantId });
  if (!doc) throw httpError(404, 'Admission cycle not found');
  const before = doc.toObject();
  doc.set(pick(body, CYCLE_FIELDS));
  if (body.regeneratePublicLink) doc.publicToken = null;
  ensurePublicToken(doc);
  await doc.save();
  await audit(ctx, 'sis.admission_cycle', doc._id, 'sis.admission_cycle.updated', { before, after: doc.toObject() });
  return doc.toObject();
}

/** Seats per class and quota, with how many are taken (offered, accepted or enrolled). */
async function seatMatrix(ctx, cycleId) {
  const tenantId = tenantOf(ctx);
  const cycle = await AdmissionCycle.findOne({ _id: oid(cycleId, 'cycle id'), rootAccountId: tenantId }).lean();
  if (!cycle) throw httpError(404, 'Admission cycle not found');
  const counts = await AdmissionApplication.aggregate([
    { $match: { rootAccountId: tenantId, cycleId: cycle._id } },
    { $group: { _id: { classLevel: '$classLevel', quota: '$quota', stage: '$stage' }, n: { $sum: 1 } } },
  ]);
  const key = (c, q) => `${c}|${q}`;
  const rows = new Map();
  for (const s of cycle.seats) {
    rows.set(key(s.classLevel, s.quota), { classLevel: s.classLevel, quota: s.quota, capacity: s.capacity, taken: 0, pipeline: 0, byStage: {} });
  }
  for (const c of counts) {
    const k = key(c._id.classLevel, c._id.quota);
    if (!rows.has(k)) rows.set(k, { classLevel: c._id.classLevel, quota: c._id.quota, capacity: 0, taken: 0, pipeline: 0, byStage: {} });
    const row = rows.get(k);
    row.byStage[c._id.stage] = c.n;
    if (SEAT_STAGES.includes(c._id.stage)) row.taken += c.n;
    else if (!['rejected', 'withdrawn'].includes(c._id.stage)) row.pipeline += c.n;
  }
  const list = [...rows.values()].map((r) => ({ ...r, available: Math.max(0, r.capacity - r.taken) }));
  list.sort((a, b) => a.classLevel.localeCompare(b.classLevel, undefined, { numeric: true }) || a.quota.localeCompare(b.quota));
  return { cycle, seats: list };
}

// ——— Applications ———

const APPLICANT_FIELDS = ['firstName', 'middleName', 'lastName', 'dateOfBirth', 'gender', 'socialCategory', 'previousSchool'];
const GUARDIAN_FIELDS = ['name', 'relationship', 'phone', 'email'];

async function findCycleOr404(tenantId, cycleId) {
  const cycle = await AdmissionCycle.findOne({ _id: oid(cycleId, 'cycle id'), rootAccountId: tenantId });
  if (!cycle) throw httpError(404, 'Admission cycle not found');
  return cycle;
}

async function findApplicationOr404(tenantId, id) {
  const app = await AdmissionApplication.findOne({ _id: oid(id, 'application id'), rootAccountId: tenantId });
  if (!app) throw httpError(404, 'Application not found');
  return app;
}

function mergeSub(existing, body, fields) {
  const base = existing ? (existing.toObject ? existing.toObject() : existing) : {};
  const out = { ...base };
  for (const f of fields) if (body && body[f] !== undefined) out[f] = body[f];
  return out;
}

async function listApplications(ctx, query = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (query.cycleId) filter.cycleId = oid(query.cycleId, 'cycle id');
  if (query.stage) filter.stage = { $in: String(query.stage).split(',').filter((s) => STAGES.includes(s)) };
  if (query.classLevel) filter.classLevel = String(query.classLevel);
  if (query.quota) filter.quota = String(query.quota);
  if (query.followUpDue === 'true') filter.followUpAt = { $ne: null, $lte: new Date() };
  if (query.search) {
    const rx = new RegExp(String(query.search).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ 'applicant.firstName': rx }, { 'applicant.lastName': rx }, { applicationNumber: rx }, { 'guardian.phone': rx }, { 'guardian.name': rx }];
  }
  const limit = Math.min(200, Math.max(1, parseInt(query.limit, 10) || 50));
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const [rows, total, byStage] = await Promise.all([
    AdmissionApplication.find(filter).select('-notes -stageHistory').sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AdmissionApplication.countDocuments(filter),
    AdmissionApplication.aggregate([
      { $match: { ...filter, stage: { $exists: true } } },
      { $group: { _id: '$stage', n: { $sum: 1 } } },
    ]),
  ]);
  return {
    data: rows,
    stageCounts: Object.fromEntries(byStage.map((s) => [s._id, s.n])),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function createApplication(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const cycle = await findCycleOr404(tenantId, body.cycleId);
  if (!cycle.isOpen) throw httpError(400, 'This admission cycle is closed');
  const stage = body.stage === 'applied' ? 'applied' : 'enquiry';
  let siblingStudentId = null;
  if (body.siblingStudentId) {
    siblingStudentId = oid(body.siblingStudentId, 'sibling id');
    if (!(await StudentRecord.exists({ _id: siblingStudentId, rootAccountId: tenantId }))) throw httpError(400, 'Sibling not found in this school');
  }
  const seq = await SisCounter.next(tenantId, `application:${cycle._id}`);
  const doc = await AdmissionApplication.create({
    cycleId: cycle._id,
    applicationNumber: `${cycle.applicationPrefix || 'APP-'}${String(seq).padStart(4, '0')}`,
    stage,
    source: body.source,
    quota: body.quota,
    classLevel: body.classLevel,
    applicant: mergeSub(null, body.applicant, APPLICANT_FIELDS),
    guardian: mergeSub(null, body.guardian, GUARDIAN_FIELDS),
    siblingStudentId,
    followUpAt: body.followUpAt || null,
    documents: (cycle.requiredDocuments || []).map((type) => ({ type, status: 'pending' })),
    notes: body.note ? [{ text: body.note, by: ctx.actorId }] : [],
    stageHistory: [{ from: null, to: stage, by: ctx.actorId }],
    rootAccountId: tenantId,
    accountId: tenantId,
    createdBy: ctx.actorId,
  });
  await audit(ctx, 'sis.admission_application', doc._id, 'sis.admission.created', { after: doc.toObject() });
  return doc.toObject();
}

async function getApplication(ctx, id) {
  const tenantId = tenantOf(ctx);
  const app = (await findApplicationOr404(tenantId, id)).toObject();
  const cycle = await AdmissionCycle.findOne({ _id: app.cycleId, rootAccountId: tenantId }).lean();
  return { application: app, cycle, allowedStages: TRANSITIONS[app.stage] || [] };
}

async function updateApplication(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const app = await findApplicationOr404(tenantId, id);
  if (app.stage === 'enrolled') throw httpError(400, 'This applicant is already enrolled; edit the student record instead');
  const before = app.toObject();
  if (body.applicant) app.applicant = mergeSub(app.applicant, body.applicant, APPLICANT_FIELDS);
  if (body.guardian) app.guardian = mergeSub(app.guardian, body.guardian, GUARDIAN_FIELDS);
  if (body.test) app.test = mergeSub(app.test, body.test, ['scheduledAt', 'score', 'maxScore', 'remarks']);
  for (const f of ['source', 'quota', 'classLevel', 'followUpAt']) if (body[f] !== undefined) app[f] = body[f];
  if (body.assignedTo !== undefined) app.assignedTo = body.assignedTo ? oid(body.assignedTo, 'user id') : null;
  if (body.offer) app.offer = mergeSub(app.offer, body.offer, ['expiresAt', 'section']);
  await app.save();
  await audit(ctx, 'sis.admission_application', app._id, 'sis.admission.updated', { before, after: app.toObject() });
  return app.toObject();
}

async function setDocument(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const app = await findApplicationOr404(tenantId, id);
  const { type } = body;
  if (!AdmissionApplication.DOCUMENT_TYPES.includes(type)) throw httpError(400, 'Unknown document type');
  if (body.status && !AdmissionApplication.DOCUMENT_STATUSES.includes(body.status)) throw httpError(400, 'Unknown document status');
  let entry = app.documents.find((d) => d.type === type && (type !== 'other' || !body.documentId || String(d._id) === String(body.documentId)));
  if (!entry) {
    app.documents.push({ type });
    entry = app.documents[app.documents.length - 1];
  }
  if (body.status) entry.status = body.status;
  if (body.note !== undefined) entry.note = body.note;
  if (body.fileAssetId !== undefined) entry.fileAssetId = body.fileAssetId ? oid(body.fileAssetId, 'file id') : null;
  entry.updatedAt = new Date();
  entry.updatedBy = ctx.actorId;
  await app.save();
  await audit(ctx, 'sis.admission_application', app._id, 'sis.admission.document', { after: entry.toObject() });
  return app.toObject();
}

async function addNote(ctx, id, text) {
  const tenantId = tenantOf(ctx);
  if (!text || !String(text).trim()) throw httpError(400, 'Note is empty');
  const app = await findApplicationOr404(tenantId, id);
  app.notes.push({ text: String(text).trim(), by: ctx.actorId });
  await app.save();
  return app.toObject();
}

async function seatsLeft(tenantId, app) {
  const cycle = await AdmissionCycle.findOne({ _id: app.cycleId, rootAccountId: tenantId }).lean();
  const seat = (cycle?.seats || []).find((s) => s.classLevel === app.classLevel && s.quota === app.quota);
  if (!seat) return null; // no seat matrix row: no limit configured
  const taken = await AdmissionApplication.countDocuments({
    rootAccountId: tenantId,
    cycleId: app.cycleId,
    classLevel: app.classLevel,
    quota: app.quota,
    stage: { $in: SEAT_STAGES },
    _id: { $ne: app._id },
  });
  return seat.capacity - taken;
}

async function moveStage(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const app = await findApplicationOr404(tenantId, id);
  const to = body.to;
  if (!STAGES.includes(to) || to === 'enrolled') throw httpError(400, 'Choose a valid next stage (use Enrol to admit)');
  if (!(TRANSITIONS[app.stage] || []).includes(to)) {
    throw httpError(400, `An application that is ${app.stage.replace('_', ' ')} cannot move to ${to.replace('_', ' ')}`, 'BAD_TRANSITION');
  }
  if (to === 'offered') {
    const cycle = await AdmissionCycle.findOne({ _id: app.cycleId, rootAccountId: tenantId }).lean();
    const missing = app.documents.filter((d) => (cycle?.requiredDocuments || []).includes(d.type) && !['received', 'verified'].includes(d.status));
    if (missing.length && !body.force) {
      throw httpError(409, `Documents still pending: ${missing.map((d) => d.type.replace(/_/g, ' ')).join(', ')}`, 'DOCUMENTS_PENDING');
    }
    const left = await seatsLeft(tenantId, app);
    if (left !== null && left <= 0 && !body.force) {
      throw httpError(409, `No ${app.quota.replace('_', ' ')} seats left in class ${app.classLevel}`, 'SEATS_FULL');
    }
    app.offer = { ...(app.offer?.toObject ? app.offer.toObject() : app.offer || {}), offeredAt: new Date(), ...(body.offer || {}) };
  }
  const from = app.stage;
  app.stage = to;
  app.stageHistory.push({ from, to, note: body.note || (body.force ? 'Override' : ''), by: ctx.actorId });
  await app.save();
  await audit(ctx, 'sis.admission_application', app._id, 'sis.admission.stage', {
    before: { stage: from },
    after: { stage: to, note: body.note || '', force: Boolean(body.force) },
    severity: body.force ? 'warning' : 'info',
  });
  require('./webhooks.service').emit(tenantId, 'admission.stage_changed', { applicationId: String(app._id), applicationNumber: app.applicationNumber, classLevel: app.classLevel, from, to });
  return app.toObject();
}

async function nextAdmissionNumber(tenantId, prefix) {
  for (let i = 0; i < 50; i += 1) {
    const seq = await SisCounter.next(tenantId, 'admission_number');
    const candidate = `${prefix || 'ADM-'}${String(seq).padStart(4, '0')}`;
    if (!(await StudentRecord.exists({ rootAccountId: tenantId, admissionNumber: candidate }))) return candidate;
  }
  throw httpError(409, 'Could not find a free admission number; enter one by hand');
}

/** Admit an accepted (or offered) applicant: create the student record and guardian. */
async function enroll(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const app = await findApplicationOr404(tenantId, id);
  if (app.stage === 'enrolled') throw httpError(409, 'Already enrolled', 'ALREADY_ENROLLED');
  if (!['accepted', 'offered'].includes(app.stage)) throw httpError(400, 'Only an offered or accepted applicant can be enrolled');
  const cycle = await AdmissionCycle.findOne({ _id: app.cycleId, rootAccountId: tenantId }).lean();
  const admissionNumber = body.admissionNumber ? String(body.admissionNumber).trim() : await nextAdmissionNumber(tenantId, cycle?.admissionNumberPrefix);

  // Claim the application first so two clicks can't create two students.
  const claimed = await AdmissionApplication.findOneAndUpdate(
    { _id: app._id, rootAccountId: tenantId, stage: app.stage },
    { $set: { stage: 'enrolled' }, $push: { stageHistory: { from: app.stage, to: 'enrolled', by: ctx.actorId, note: `Admission ${admissionNumber}` } } },
    { returnDocument: 'after' }
  );
  if (!claimed) throw httpError(409, 'This application changed while enrolling; reload and try again', 'CONFLICT');

  let student;
  try {
    student = await people.createStudent(ctx, {
      admissionNumber,
      firstName: app.applicant.firstName,
      middleName: app.applicant.middleName,
      lastName: app.applicant.lastName,
      dateOfBirth: app.applicant.dateOfBirth,
      gender: app.applicant.gender,
      socialCategory: app.applicant.socialCategory,
      previousSchool: app.applicant.previousSchool,
      classLevel: app.classLevel,
      section: body.section || app.offer?.section || '',
      status: 'enrolled',
      admissionDate: body.admissionDate || new Date(),
    });
  } catch (err) {
    await AdmissionApplication.updateOne(
      { _id: app._id, rootAccountId: tenantId },
      { $set: { stage: app.stage }, $pop: { stageHistory: 1 } }
    );
    throw err;
  }

  if (app.guardian?.name) {
    const parts = app.guardian.name.trim().split(/\s+/);
    const Guardian = require('../../models/sis/guardian.model');
    const existing = app.guardian.phone ? await Guardian.findOne({ rootAccountId: tenantId, phone: app.guardian.phone }).select('_id').lean() : null;
    const rel = require('../../models/sis/guardianLink.model').RELATIONSHIPS.includes(app.guardian.relationship) ? app.guardian.relationship : 'guardian';
    await people.addGuardian(
      ctx,
      student._id,
      existing
        ? { guardianId: existing._id, relationship: rel, isPrimary: true }
        : { guardian: { firstName: parts[0], lastName: parts.slice(1).join(' '), phone: app.guardian.phone, email: app.guardian.email }, link: { relationship: rel, isPrimary: true } }
    );
  }

  await AdmissionApplication.updateOne({ _id: app._id, rootAccountId: tenantId }, { $set: { studentRecordId: student._id } });
  await audit(ctx, 'sis.admission_application', app._id, 'sis.admission.enrolled', { after: { studentRecordId: String(student._id), admissionNumber } });
  return { application: { ...claimed.toObject(), studentRecordId: student._id }, student };
}

// ——— Online application form (no sign-in) ———

/** The open cycle behind a public link, or 404. The link, not the web address, decides the school. */
async function publicCycleOr404(token) {
  if (!token || typeof token !== 'string' || token.length < 16 || token.length > 64) throw httpError(404, 'This application form is not available');
  const cycle = await AdmissionCycle.findOne({ publicToken: token, publicFormEnabled: true }).setOptions({ skipTenantScope: true });
  const now = new Date();
  if (!cycle || !cycle.isOpen || (cycle.opensAt && cycle.opensAt > now) || (cycle.closesAt && cycle.closesAt < now)) {
    throw httpError(404, 'This application form is not available');
  }
  return cycle;
}

async function publicForm(token) {
  const cycle = await publicCycleOr404(token);
  const Account = require('../../models/account.model');
  const school = await Account.findById(cycle.rootAccountId).select('name').lean();
  const classes = [...new Set((cycle.seats || []).map((s) => s.classLevel))];
  return {
    schoolName: school?.name || '',
    cycleName: cycle.name,
    intro: cycle.publicFormIntro || '',
    classes,
    requiredDocuments: cycle.requiredDocuments || [],
  };
}

const PHONE_RX = /^[+]?[0-9 -]{8,16}$/;

async function submitPublicApplication(token, body = {}, { ip } = {}) {
  // Honeypot: real families never see or fill this field.
  if (body.website) throw httpError(400, 'Could not submit the form');
  const cycle = await publicCycleOr404(token);
  const tenantId = cycle.rootAccountId;
  const applicant = body.applicant || {};
  const guardian = body.guardian || {};
  const problems = [];
  if (!String(applicant.firstName || '').trim()) problems.push("Child's first name is required");
  if (!String(body.classLevel || '').trim()) problems.push('Class is required');
  const classes = (cycle.seats || []).map((s) => s.classLevel);
  if (classes.length && !classes.includes(String(body.classLevel))) problems.push('Choose a class from the list');
  if (!String(guardian.name || '').trim()) problems.push("Parent's name is required");
  if (!PHONE_RX.test(String(guardian.phone || '').trim())) problems.push('A valid phone number is required');
  if (problems.length) throw httpError(400, problems.join('. '), 'INVALID');

  const phone = String(guardian.phone).trim();
  const recent = await AdmissionApplication.countDocuments({
    rootAccountId: tenantId,
    cycleId: cycle._id,
    'guardian.phone': phone,
    'submittedOnline.at': { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
  });
  if (recent >= 5) throw httpError(429, 'Too many applications from this phone number today. Please contact the school office.');

  const seq = await SisCounter.next(tenantId, `application:${cycle._id}`);
  const doc = await AdmissionApplication.create({
    cycleId: cycle._id,
    applicationNumber: `${cycle.applicationPrefix || 'APP-'}${String(seq).padStart(4, '0')}`,
    stage: 'applied',
    source: 'website',
    quota: 'general',
    classLevel: String(body.classLevel).trim(),
    applicant: mergeSub(null, applicant, APPLICANT_FIELDS),
    guardian: mergeSub(null, { ...guardian, phone }, GUARDIAN_FIELDS),
    documents: (cycle.requiredDocuments || []).map((type) => ({ type, status: 'pending' })),
    notes: body.message ? [{ text: `From the family: ${String(body.message).slice(0, 1500)}` }] : [],
    stageHistory: [{ from: null, to: 'applied', note: 'Applied online' }],
    submittedOnline: { at: new Date(), ip: ip || '' },
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  return { applicationNumber: doc.applicationNumber, cycleName: cycle.name };
}

/** Funnel numbers for a cycle: how many reached each stage, by source. */
async function funnel(ctx, cycleId) {
  const tenantId = tenantOf(ctx);
  const cycle = await findCycleOr404(tenantId, cycleId);
  const rows = await AdmissionApplication.aggregate([
    { $match: { rootAccountId: tenantId, cycleId: cycle._id } },
    { $group: { _id: { stage: '$stage', source: '$source' }, n: { $sum: 1 } } },
  ]);
  const byStage = {};
  const bySource = {};
  for (const r of rows) {
    byStage[r._id.stage] = (byStage[r._id.stage] || 0) + r.n;
    bySource[r._id.source] = (bySource[r._id.source] || 0) + r.n;
  }
  const total = rows.reduce((n, r) => n + r.n, 0);
  return { total, byStage, bySource, conversion: total ? Math.round(((byStage.enrolled || 0) / total) * 1000) / 10 : 0 };
}

module.exports = {
  TRANSITIONS,
  listCycles,
  createCycle,
  updateCycle,
  seatMatrix,
  listApplications,
  createApplication,
  getApplication,
  updateApplication,
  setDocument,
  addNote,
  moveStage,
  enroll,
  funnel,
  publicForm,
  submitPublicApplication,
};
