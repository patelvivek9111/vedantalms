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
const SisCounter = require('../../models/sis/sisCounter.model');
const { recordAuditEvent } = require('../academicAudit.service');
const schoolAccess = require('./schoolAccess.service');
const courseEnrollment = require('./courseEnrollment.service');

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

function cleanEmail(value) {
  return String(value || '').toLowerCase().trim();
}

function assertEmail(value, message) {
  const email = cleanEmail(value);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, message, 'EMAIL_REQUIRED');
  }
  return email;
}

/**
 * The sign-in address and the inbox that receives the link can differ. A new
 * school address often has no mailbox yet, so the student gives an email they
 * already open and sets the password from there.
 */
async function sendStudentPasswordLink({ tenantId, actorId, user, notifyEmail }) {
  const loginEmail = cleanEmail(user.email);
  const to = assertEmail(notifyEmail || loginEmail, 'Enter an email the student can open');
  if (cleanEmail(user.personalEmail) !== to) {
    user.personalEmail = to;
    await user.save();
  }

  const AccountInvite = require('../../models/accountInvite.model');
  await AccountInvite.updateMany(
    { rootAccountId: tenantId, email: loginEmail, acceptedAt: null },
    { $set: { expiresAt: new Date() } }
  );
  const { invite, rawToken } = await AccountInvite.createInvite({
    rootAccountId: tenantId,
    email: loginEmail,
    role: 'student',
    invitedBy: actorId,
    ttlHours: 24 * 7,
  });
  const base = (process.env.FRONTEND_URL || process.env.PUBLIC_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const inviteUrl = `${base}/accept-invite?token=${encodeURIComponent(rawToken)}`;
  let emailed = false;
  try {
    const Account = require('../../models/account.model');
    const { sendEmail } = require('../../utils/emailService');
    const { buildStudentActivationInviteEmail } = require('../../utils/inviteEmailTemplate');
    const account = await Account.findById(tenantId).select('name').lean();
    const mail = buildStudentActivationInviteEmail({
      accountName: account?.name,
      schoolEmail: loginEmail,
      inviteUrl,
      expiresAt: invite.expiresAt,
    });
    const sent = await sendEmail(to, mail.subject, mail.html, mail.text, { rootAccountId: tenantId });
    emailed = sent?.success === true;
  } catch (err) {
    console.warn('Student invite email not sent:', err.message);
  }
  return { inviteUrl, notifyEmail: to, emailed };
}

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

/** Typed numbers that must have a set length. What was already on the record is left alone. */
function assertNumberLengths(update, existing = {}) {
  const apaar = String(update.ids?.apaarId || '').replace(/\D/g, '');
  if (apaar && apaar.length !== 12 && apaar !== existing.ids?.apaarId) throw httpError(400, 'An APAAR ID has 12 digits');
  const { pincode, country } = update.address || {};
  const pin = String(pincode || '').replace(/\s/g, '');
  if (pin && pincode !== existing.address?.pincode && /^(india|in|)$/i.test(String(country || '').trim()) && !/^[1-9]\d{5}$/.test(pin)) throw httpError(400, 'A PIN code has 6 digits');
}

/** Aadhaar: never keep more than the last four digits, whatever the client sends. */
function normaliseIds(update) {
  if (update.section !== undefined) update.section = String(update.section || '').trim().toUpperCase();
  if (!update.ids) return;
  const raw = String(update.ids.aadhaar || update.ids.aadhaarLast4 || '').replace(/\D/g, '');
  delete update.ids.aadhaar;
  if (raw) update.ids.aadhaarLast4 = raw.slice(-4);
  const apaar = String(update.ids.apaarId || '').replace(/\D/g, '');
  if (update.ids.apaarId !== undefined) update.ids.apaarId = apaar;
  if (apaar.length === 12 && (!update.ids.apaarStatus || update.ids.apaarStatus === 'not_started')) {
    // Typing the ID from the portal is the same as marking it linked on the APAAR screen.
    update.ids.apaarStatus = 'linked';
    update.ids.apaarUpdatedAt = new Date();
  }
}

function withLinkedApaar(student) {
  if (!student?.ids) return student;
  const stored = student.ids.apaarStatus || 'not_started';
  if (stored === 'not_started' && String(student.ids.apaarId || '').replace(/\D/g, '').length === 12) {
    student.ids = { ...student.ids, apaarStatus: 'linked' };
  }
  return student;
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

/** Put the student in the courses of their class and approved choices. */
function syncCourses(ctx, tenantId, studentId) {
  return courseEnrollment.safely(courseEnrollment.syncStudent({ tenantId, studentId, actorId: ctx.actorId }));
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

/** One text to compare before and after a save. It is never stored. */
const medicalText = (student) => JSON.stringify(['allergies', 'conditions', 'emergencyNotes'].map((k) => student.medical?.[k] || ''));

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

/** Name, admission number, class like 6-A, or a full APAAR ID. Short numbers must not match inside an APAAR ID. */
function studentSearchClause(term) {
  const raw = String(term || '').trim().slice(0, 40);
  const safe = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(safe, 'i');
  const or = [{ firstName: rx }, { middleName: rx }, { lastName: rx }, { nameRegional: rx }, { admissionNumber: rx }];
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 8) or.push({ 'ids.apaarId': new RegExp(digits.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') });
  const classMatch = raw.match(/^([A-Za-z0-9]+)\s*[-/]\s*([A-Za-z0-9]+)$/);
  if (classMatch) {
    const level = classMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const section = classMatch[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    or.push({ classLevel: new RegExp(`^${level}$`, 'i'), section: new RegExp(`^${section}$`, 'i') });
  }
  return { $or: or };
}

async function listStudents(ctx, query = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const filter = { rootAccountId: tenantId };
  if (query.status) filter.status = String(query.status);
  if (query.classLevel) filter.classLevel = String(query.classLevel);
  if (query.section) filter.section = String(query.section);
  if (query.login === 'none') filter.userId = null;
  if (query.login === 'linked') filter.userId = { $type: 'objectId' };
  if (query.login === 'left') filter._id = { $in: (await schoolAccess.leftWithAccess(tenantId)).map((r) => r._id) };
  if (query.search) {
    // Each word must match some part of the student, so "Asha Patel" finds
    // first name Asha and last name Patel instead of looking for that whole
    // string in a single field.
    const terms = String(query.search).trim().split(/\s+/).filter(Boolean).slice(0, 6);
    const clauses = terms.map((term) => studentSearchClause(term));
    if (clauses.length === 1) Object.assign(filter, clauses[0]);
    else filter.$and = [...(filter.$and || []), ...clauses];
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
  return { data: rows.map(withLinkedApaar), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

/** Ends access for the past students staff chose. Anyone who is back, or already closed, is left alone. */
async function endLeftAccess(ctx, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const chosen = new Set((Array.isArray(body.studentIds) ? body.studentIds : []).map(String));
  if (!chosen.size) throw httpError(400, 'Choose at least one student', 'STUDENTS_REQUIRED');
  const leavers = (await schoolAccess.leftWithAccess(tenantId)).filter((r) => chosen.has(String(r._id)));
  for (const r of leavers) {
    await schoolAccess.endAccess({ tenantId, userId: r.userId, actorId: ctx.actorId });
    await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.student', entityId: r._id, action: 'sis.students.left_access_ended', after: { status: r.status }, severity: 'warning', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  }
  return { ended: leavers.length };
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

/** One APAAR ID belongs to one student, so a typo that copies someone else's ID is caught. */
async function assertApaarFree(tenantId, ids, exceptId = null) {
  const apaar = String(ids?.apaarId || '').replace(/\D/g, '');
  if (apaar.length !== 12) return;
  const filter = { rootAccountId: tenantId, 'ids.apaarId': apaar };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await StudentRecord.exists(filter)) throw httpError(409, 'Another student already has that APAAR ID. Please check the number.', 'DUPLICATE_APAAR');
}

/** College students: the programme must be this institution's, and long enough for the semester. */
async function assertPlace(tenantId, fields, student = null) {
  if (fields.programId === undefined && fields.college === undefined) return;
  if (fields.programId === '') fields.programId = null;
  await require('./college.service').checkPlace(tenantId, fields, student);
}

const hook = (tenantId, event, s) => require('./webhooks.service').emit(tenantId, event, { studentId: String(s._id), admissionNumber: s.admissionNumber, classLevel: s.classLevel, section: s.section, status: s.status });

/** The school's next free admission number (ADM-0001, ADM-0002, …), shared with Admissions. */
async function nextAdmissionNumber(tenantId, prefix) {
  for (let i = 0; i < 50; i += 1) {
    const seq = await SisCounter.next(tenantId, 'admission_number');
    const candidate = `${prefix || 'ADM-'}${String(seq).padStart(4, '0')}`;
    if (!(await StudentRecord.exists({ rootAccountId: tenantId, admissionNumber: candidate }))) return candidate;
  }
  throw httpError(409, 'Could not find a free admission number; enter one by hand');
}

/** What nextAdmissionNumber would give now, without using it up. */
async function peekAdmissionNumber(tenantId, prefix) {
  const counter = await SisCounter.findOne({ rootAccountId: tenantId, key: 'admission_number' }).setOptions({ skipTenantScope: true }).lean();
  for (let i = 1; i <= 50; i += 1) {
    const candidate = `${prefix || 'ADM-'}${String((counter?.seq || 0) + i).padStart(4, '0')}`;
    if (!(await StudentRecord.exists({ rootAccountId: tenantId, admissionNumber: candidate }))) return candidate;
  }
  return '';
}

/**
 * The admission number is the one student ID: copy it onto the linked login, so the student,
 * their teachers and the older Office screens all see and search the same number.
 */
async function syncLoginProfile(record) {
  if (!record?.userId) return;
  await User.updateOne(
    { _id: record.userId, rootAccountId: record.rootAccountId },
    { $set: { 'studentProfile.admissionNumber': record.admissionNumber } }
  ).setOptions({ skipTenantScope: true });
}

/**
 * Give a student record a login: link the school's existing student login with this email,
 * or create one and email a set-password link (also returned, to share another way).
 */
async function grantStudentLogin(ctx, studentId, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const record = await findStudentOr404(tenantId, studentId);
  if (record.userId) throw httpError(409, 'This student already has a login', 'ALREADY_LINKED');
  if (schoolAccess.GONE.includes(record.status)) throw httpError(409, 'This student has left the school', 'ALREADY_LEFT');
  const email = String(body.email || record.contact?.email || '').toLowerCase().trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Enter the student’s email address', 'EMAIL_REQUIRED');

  let user = await User.findOne({ rootAccountId: tenantId, email }).setOptions({ skipTenantScope: true });
  if (user && user.role !== 'student') throw httpError(409, 'This email already belongs to a staff or parent login. Use the student’s own email.', 'EMAIL_IN_USE');
  if (user && (await StudentRecord.exists({ rootAccountId: tenantId, userId: user._id }))) {
    throw httpError(409, 'This login is already linked to another student record', 'LOGIN_LINKED');
  }
  let created = false;
  if (!user) {
    const crypto = require('crypto');
    const { ensureAccountMembership } = require('../tenancy/accountMembership.service');
    user = await User.create({
      firstName: record.firstName,
      lastName: record.lastName || '-',
      email,
      password: `${crypto.randomBytes(24).toString('base64url')}Aa1!`,
      role: 'student',
      pendingPasswordSetup: true,
      rootAccountId: tenantId,
      accountId: tenantId,
      studentProfile: { admissionNumber: record.admissionNumber },
    });
    await ensureAccountMembership({ user, rootAccountId: tenantId, accountId: tenantId, role: 'student' });
    created = true;
  }
  record.userId = user._id;
  if (!record.contact?.email) record.set('contact.email', email);
  record.updatedBy = ctx.actorId;
  try {
    await record.save();
  } catch (err) {
    duplicateToHttp(err, 'This login is already linked to another student record');
  }
  await syncLoginProfile(record);
  // A child who left and was admitted again gets the same login back.
  if (user.suspendedReason) await schoolAccess.restoreAccess({ tenantId, userId: user._id, actorId: ctx.actorId });

  await syncCourses(ctx, tenantId, record._id);

  let inviteUrl = null;
  let notifyEmail = email;
  if (user.pendingPasswordSetup) {
    const sent = await sendStudentPasswordLink({
      tenantId,
      actorId: ctx.actorId,
      user,
      notifyEmail: body.notifyEmail || email,
    });
    inviteUrl = sent.inviteUrl;
    notifyEmail = sent.notifyEmail;
  }
  await audit(ctx, 'sis.student', record._id, 'sis.student.login_granted', { after: { userId: String(user._id), created, notifyEmail } });
  return { userId: user._id, email, notifyEmail, created, inviteUrl, pendingSetup: Boolean(user.pendingPasswordSetup) };
}

/** Send a fresh set-password link to an inbox the student already uses. */
async function resendStudentPasswordLink(ctx, studentId, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const record = await findStudentOr404(tenantId, studentId);
  if (!record.userId) throw httpError(409, 'This student does not have a login yet', 'NO_LOGIN');
  const user = await User.findOne({ _id: record.userId, rootAccountId: tenantId }).setOptions({ skipTenantScope: true });
  if (!user || user.role !== 'student') throw httpError(404, 'Login not found');
  if (!user.pendingPasswordSetup) throw httpError(409, 'This student has already set a password', 'PASSWORD_ALREADY_SET');
  const previousInbox = cleanEmail(user.personalEmail || user.email);
  const sent = await sendStudentPasswordLink({
    tenantId,
    actorId: ctx.actorId,
    user,
    notifyEmail: body.notifyEmail || user.personalEmail || user.email,
  });
  // A set-password link opens the student's account, so record who sent it and where.
  await audit(ctx, 'sis.student', record._id, 'sis.student.password_link_resent', {
    before: { sentTo: previousInbox },
    after: { sentTo: sent.notifyEmail, emailed: sent.emailed },
    severity: sent.notifyEmail !== previousInbox ? 'warning' : 'info',
  });
  return { userId: user._id, email: user.email, pendingSetup: true, ...sent };
}

/** Link a record to the school's student login with the same email, when there is exactly that one and it is free. */
async function autoLinkLoginByEmail(ctx, studentId) {
  const tenantId = requireTenant(ctx.tenantId);
  const record = await StudentRecord.findOne({ rootAccountId: tenantId, _id: studentId });
  const email = String(record?.contact?.email || '').toLowerCase().trim();
  if (!record || record.userId || !email) return false;
  const user = await User.findOne({ rootAccountId: tenantId, email, role: 'student' }).select('_id').setOptions({ skipTenantScope: true }).lean();
  if (!user || (await StudentRecord.exists({ rootAccountId: tenantId, userId: user._id }))) return false;
  record.userId = user._id;
  record.updatedBy = ctx.actorId;
  await record.save();
  await syncLoginProfile(record);
  await syncCourses(ctx, tenantId, record._id);
  return true;
}

function checkAdmissionDate({ dateOfBirth, admissionDate }) {
  if (dateOfBirth && admissionDate && new Date(admissionDate) <= new Date(dateOfBirth)) throw httpError(400, 'The admission date must be after the date of birth');
}

/** `classYear` is for a child admitted for a later year than this one. */
async function createStudent(ctx, body = {}, { classYear } = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  await assertAdmissionNumberFree(tenantId, body.admissionNumber);
  const fields = pickFields(body, STUDENT_FIELDS);
  checkAdmissionDate(fields);
  // Left blank, the student gets the school's next admission number.
  if (!String(fields.admissionNumber || '').trim()) fields.admissionNumber = await nextAdmissionNumber(tenantId);
  assertNumberLengths(fields);
  normaliseIds(fields);
  await assertApaarFree(tenantId, fields.ids);
  await assertPlace(tenantId, fields);
  const userId = await assertLoginInSchool(tenantId, body.userId, ['student']);
  let doc;
  try {
    doc = await StudentRecord.create({
      ...fields,
      classYear: classYear || (fields.classLevel ? courseEnrollment.schoolYear() : ''),
      userId: userId || null,
      rootAccountId: tenantId,
      accountId: tenantId,
      createdBy: ctx.actorId,
      updatedBy: ctx.actorId,
    });
  } catch (err) {
    duplicateToHttp(err, 'A student with this admission number or login already exists');
  }
  await syncLoginProfile(doc);
  await syncCourses(ctx, tenantId, doc._id);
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
  const login = student.userId
    ? await User.findOne({ _id: student.userId, rootAccountId: tenantId })
        .select('firstName lastName email personalEmail pendingPasswordSetup accountStatus studentProfile')
        .setOptions({ skipTenantScope: true })
        .lean()
    : null;
  // Older login profiles sometimes hold address/DOB that never made it onto the SIS record.
  if (login?.studentProfile) fillEmptyFromLoginProfile(student, login.studentProfile);
  withLinkedApaar(student);
  return {
    student: includeMedical ? student : stripMedical(student),
    login: login
      ? {
          _id: login._id,
          firstName: login.firstName,
          lastName: login.lastName,
          email: login.email,
          personalEmail: login.personalEmail,
          pendingPasswordSetup: login.pendingPasswordSetup,
          accountStatus: login.accountStatus,
        }
      : null,
    guardians: links.map((l) => ({ link: { ...l, guardianId: l.guardianId?._id || l.guardianId }, guardian: l.guardianId })),
    consents,
    currentConsent: currentConsentByPurpose(consents),
  };
}

function fillEmptyFromLoginProfile(student, profile) {
  if (!student.dateOfBirth && profile.dateOfBirth) student.dateOfBirth = profile.dateOfBirth;
  const src = profile.address || {};
  student.address = student.address || {};
  for (const key of ['line1', 'line2', 'city', 'district', 'state', 'pincode', 'country']) {
    if (!student.address[key] && src[key]) student.address[key] = src[key];
  }
}

async function updateStudent(ctx, studentId, body = {}) {
  const tenantId = requireTenant(ctx.tenantId);
  const student = await findStudentOr404(tenantId, studentId);
  const before = auditView(student);
  const medicalBefore = medicalText(student);
  if (body.admissionNumber !== undefined) await assertAdmissionNumberFree(tenantId, body.admissionNumber, student._id);
  const fields = pickFields(body, STUDENT_FIELDS, student);
  assertNumberLengths(fields, before);
  normaliseIds(fields);
  if (body.ids?.apaarId !== undefined) await assertApaarFree(tenantId, fields.ids, student._id);
  const userId = await assertLoginInSchool(tenantId, body.userId, ['student']);
  if (userId !== undefined) fields.userId = userId;
  await assertPlace(tenantId, fields, student);
  student.set({ ...fields, updatedBy: ctx.actorId });
  if (fields.dateOfBirth !== undefined || fields.admissionDate !== undefined) checkAdmissionDate(student);
  const classMoved = ['classLevel', 'section'].some((k) => String(before[k] ?? '') !== String(student[k] ?? ''));
  if (classMoved) student.classYear = student.classLevel ? await courseEnrollment.yearForNewClass(tenantId, student) : '';
  try {
    await student.save();
  } catch (err) {
    duplicateToHttp(err, 'A student with this admission number or login already exists');
  }
  if (student.userId && (fields.userId !== undefined || before.admissionNumber !== student.admissionNumber)) await syncLoginProfile(student);
  const after = auditView(student);
  // Says that the notes changed, never what they say. The change history looks for the difference.
  if (medicalText(student) !== medicalBefore) after.medical = '[restricted, changed]';
  await audit(ctx, 'sis.student', student._id, 'sis.student.updated', {
    before,
    after,
    severity: body.status && body.status !== before.status ? 'warning' : 'info',
  });
  if (before.status !== student.status) {
    const access = { tenantId, userId: student.userId, actorId: ctx.actorId };
    if (schoolAccess.GONE.includes(student.status)) await schoolAccess.endAccess(access);
    else if (student.status === 'enrolled') await schoolAccess.restoreAccess(access);
  }
  const loginChanged = String(before.userId || '') !== String(student.userId || '');
  if (loginChanged && before.userId) await courseEnrollment.safely(courseEnrollment.releaseLogin({ tenantId, userId: before.userId, actorId: ctx.actorId }));
  if (classMoved || loginChanged || before.status !== student.status) await syncCourses(ctx, tenantId, student._id);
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
  nextAdmissionNumber,
  peekAdmissionNumber,
  grantStudentLogin,
  resendStudentPasswordLink,
  autoLinkLoginByEmail,
  listStudents,
  endLeftAccess,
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
