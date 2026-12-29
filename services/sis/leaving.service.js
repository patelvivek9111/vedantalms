/** A student leaving the school, on one screen: dues, library books, certificates and closing the record. */
const mongoose = require('mongoose');
const StudentRecord = require('../../models/sis/studentRecord.model');
const Certificate = require('../../models/sis/certificate.model');
const LibraryLoan = require('../../models/sis/libraryLoan.model');
const User = require('../../models/user.model');
const { recordAuditEvent } = require('../academicAudit.service');
const certificates = require('./certificates.service');
const exams = require('./exams.service');

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function oid(value, label) {
  if (!mongoose.Types.ObjectId.isValid(String(value || ''))) throw httpError(400, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(String(value));
}

function tenantOf(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  return oid(ctx.tenantId, 'institution');
}

const KINDS = ['alumni', 'transferred'];

async function studentOr404(tenantId, id) {
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: oid(id, 'student') }).lean();
  if (!s) throw httpError(404, 'Student not found');
  return s;
}

/** What has to be settled before this student leaves, and what is already done. */
async function summary(ctx, studentId) {
  const tenantId = tenantOf(ctx);
  const s = await studentOr404(tenantId, studentId);
  const [due, issued, loans, everBorrowed] = await Promise.all([
    certificates.outstanding(tenantId, s._id),
    Certificate.find({ rootAccountId: tenantId, studentId: s._id, status: 'issued', type: { $in: ['tc', 'character'] }, duplicateOf: null }).select('type number issuedAt').sort({ issuedAt: -1 }).lean(),
    LibraryLoan.countDocuments({ rootAccountId: tenantId, studentId: s._id, returnedAt: null }),
    LibraryLoan.exists({ rootAccountId: tenantId, studentId: s._id }),
  ]);
  return {
    student: { _id: s._id, firstName: s.firstName, middleName: s.middleName, lastName: s.lastName, admissionNumber: s.admissionNumber, classLevel: s.classLevel, section: s.section, status: s.status },
    due,
    /** Null when the student never borrowed a book. */
    booksOut: everBorrowed ? loans : null,
    tc: issued.find((c) => c.type === 'tc') || null,
    character: issued.find((c) => c.type === 'character') || null,
    suggested: s.status === 'alumni' || exams.nextClass(s.classLevel) === null ? 'alumni' : 'transferred',
  };
}

function details(student, body) {
  const kind = student.status === 'alumni' ? 'alumni' : String(body.kind || '');
  if (!KINDS.includes(kind)) throw httpError(400, 'Choose whether the student passed out or is moving to another school');
  const { reason, leavingDate, conduct, firstAdmissionClass, feesPaidUpTo, games, remarks, overrideReason } = body;
  return { type: 'tc', studentStatus: kind, reason, leavingDate, conduct, firstAdmissionClass, feesPaidUpTo, games, remarks, overrideReason };
}

/** The transfer certificate as it would print, before anything is issued. */
async function preview(ctx, studentId, body = {}) {
  const s = await studentOr404(tenantOf(ctx), studentId);
  return certificates.issue(ctx, s._id, details(s, body), { preview: true });
}

/** Issue the transfer certificate, close the record, and add a character certificate when asked. */
async function close(ctx, studentId, body = {}) {
  const tenantId = tenantOf(ctx);
  const s = await studentOr404(tenantId, studentId);
  if (!['enrolled', 'alumni'].includes(s.status)) throw httpError(409, 'This student has already left', 'ALREADY_LEFT');
  const tc = await certificates.issue(ctx, s._id, details(s, body));
  if (!body.character) return { tc, character: null };
  try {
    return { tc, character: await certificates.issue(ctx, s._id, { type: 'character', conduct: body.conduct }) };
  } catch (err) {
    // The record is closed and the TC is out, so say what is left instead of failing the whole request.
    if (!err.status) console.error('Character certificate failed while closing a record:', err.message);
    return { tc, character: null, characterError: err.status ? err.message : 'Something went wrong' };
  }
}

/** Ask the accountant (or the school admin when there is none) to clear the dues of a student who is leaving. */
async function askAccountant(ctx, studentId) {
  const tenantId = tenantOf(ctx);
  const s = await studentOr404(tenantId, studentId);
  const due = await certificates.outstanding(tenantId, s._id);
  if (!due) throw httpError(409, 'No fees are due', 'NO_DUES');
  const find = (role) => User.find({ rootAccountId: tenantId, role, accountStatus: { $ne: 'suspended' } }).select('_id').lean();
  let to = await find('accountant');
  const link = to.length ? '/fees' : '/registrar/fees';
  if (!to.length) to = await find('admin');
  if (!to.length) throw httpError(409, 'No accountant or school admin has a login yet');
  const { createNotification } = require('../notification/notificationCreate.service');
  const name = [s.firstName, s.lastName].filter(Boolean).join(' ');
  const place = [s.classLevel, s.section].filter(Boolean).join('-');
  for (const u of to) {
    await createNotification(u._id, {
      type: 'system',
      title: `${name} is leaving, fees due`,
      message: `₹${(due / 100).toLocaleString('en-IN')} is due from ${name} (${s.admissionNumber}${place ? `, class ${place}` : ''}). The Office is waiting to issue the transfer certificate.`,
      link,
    });
  }
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.student', entityId: s._id, action: 'sis.student.dues_reminder_sent', after: { due, told: to.length }, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return { told: to.length };
}

module.exports = { summary, preview, close, askAccountant };
