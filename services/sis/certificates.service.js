/**
 * Certificates: bonafide, transfer (TC), character and migration, each with a QR code that
 * anyone can check on the school's verification page. Office only (enforced in routes).
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const Certificate = require('../../models/sis/certificate.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const SisCounter = require('../../models/sis/sisCounter.model');
const FeeDemand = require('../../models/sis/feeDemand.model');
const PromotionRecord = require('../../models/sis/promotionRecord.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const DailyAttendance = require('../../models/sis/dailyAttendance.model');
const Program = require('../../models/program.model');
const CourseRegistration = require('../../models/sis/courseRegistration.model');
const SemesterMove = require('../../models/sis/semesterMove.model');
const UniExam = require('../../models/sis/uniExam.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');
const { withTransaction } = require('../../utils/withTransaction');
const schoolAccess = require('./schoolAccess.service');
const { profileFor, parentsOf, ddmmyyyy, fullName } = require('./govt.service');

const { CERTIFICATE_TYPES } = Certificate;
const PREFIX = { bonafide: 'BON', tc: 'TC', character: 'CHR', migration: 'MIG' };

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

const isAdmin = (ctx) => permissionRole(ctx.user) === 'admin';

// ——— Dates in words, as Indian certificates print them ———

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const ORD = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function below100(n) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}
function numberWords(n) {
  if (n === 0) return 'Zero';
  const parts = [];
  if (n >= 1000) parts.push(`${below100(Math.floor(n / 1000))} Thousand`);
  const h = Math.floor((n % 1000) / 100);
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (n % 100) parts.push(below100(n % 100));
  return parts.join(' ');
}
function ordinal(d) {
  if (d <= 20) return ORD[d];
  if (d === 30) return 'Thirtieth';
  const t = Math.floor(d / 10);
  return `${TENS[t]} ${ORD[d % 10]}`;
}
function dateInWords(d) {
  if (!d) return '';
  const x = new Date(d);
  return `${ordinal(x.getUTCDate())} ${MONTHS[x.getUTCMonth()]} ${numberWords(x.getUTCFullYear())}`;
}
const CLASS_WORDS = { nursery: 'Nursery', lkg: 'LKG', ukg: 'UKG' };
function classInWords(c) {
  const n = Number(c);
  if (Number.isFinite(n) && n > 0) return ORD[n] || numberWords(n);
  return CLASS_WORDS[String(c).toLowerCase()] || String(c || '');
}

// ——— Helpers ———

function schoolYearOf(d = new Date()) {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

async function nextNumber(tenantId, type, session, when = new Date()) {
  const yr = schoolYearOf(when);
  const short = `${yr.slice(2, 4)}${yr.slice(5, 7)}`;
  const seq = await SisCounter.next(tenantId, `cert:${type}:${yr}`, { session });
  return `${PREFIX[type]}/${short}/${String(seq).padStart(4, '0')}`;
}

async function outstanding(tenantId, studentId) {
  const agg = await FeeDemand.aggregate([
    { $match: { rootAccountId: tenantId, studentId, status: { $in: ['open', 'partial'] } } },
    { $group: { _id: null, due: { $sum: { $subtract: ['$total', { $add: ['$paid', '$waived'] }] } } } },
  ]);
  return Math.max(0, agg[0]?.due || 0);
}

async function attendanceThisYear(tenantId, student) {
  const yr = schoolYearOf();
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, academicYear: yr, classLevel: student.classLevel, section: student.section }).lean();
  if (!cls) return { workingDays: null, daysPresent: null };
  const regs = await DailyAttendance.find({ rootAccountId: tenantId, classGroupId: cls._id, period: -1 }).select('entries').lean();
  let present = 0;
  for (const r of regs) {
    const e = r.entries.find((x) => String(x.studentId) === String(student._id));
    if (!e) continue;
    if (['present', 'late'].includes(e.status)) present += 1;
    else if (e.status === 'half_day') present += 0.5;
  }
  return { workingDays: regs.length, daysPresent: present, classGroup: cls };
}

async function subjectsOf(tenantId, student, cls) {
  const board = (student.govt?.boardSubjects || []).filter((s) => s.code || s.name);
  if (board.length) return board.map((s) => [s.code, s.name].filter(Boolean).join(' '));
  if (!cls) return [];
  const subs = await ClassSubject.find({ rootAccountId: tenantId, classGroupId: cls._id }).select('subject').lean();
  return subs.map((s) => s.subject).sort();
}

/** For a student on a degree programme: the programme, the semester, and how their exams went. Null for school students. */
async function collegeStudy(tenantId, s) {
  if (!s.programId || !s.college?.semester) return null;
  const program = await Program.findOne({ rootAccountId: tenantId, _id: s.programId, level: { $ne: 'school' } }).select('code name').lean();
  if (!program) return null;
  const college = require('./college.service');
  const [results, regs, move] = await Promise.all([
    college.latestResults(tenantId, s._id, { publishedOnly: true }),
    CourseRegistration.find({ rootAccountId: tenantId, studentId: s._id, status: 'approved' }).select('courses').lean(),
    SemesterMove.findOne({ rootAccountId: tenantId, studentId: s._id }).sort({ createdAt: -1 }).lean(),
  ]);
  const newest = [...results].sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0))[0];
  const exam = newest && (await UniExam.findOne({ rootAccountId: tenantId, _id: newest.examId }).select('name').lean());
  const courses = new Map(regs.flatMap((r) => r.courses.filter((c) => c.status === 'registered')).concat(results).map((c) => [c.courseCode, [c.courseCode, c.title].filter(Boolean).join(' ')]));
  const failed = results.filter((r) => r.passed === false).map((r) => r.courseCode).sort();
  const cgpa = college.gpa(results);
  const outcome = failed.length ? `Still to pass ${failed.join(', ')}` : results.length ? 'Passed' : '';
  return {
    program,
    semester: s.college.semester,
    subjects: [...courses.keys()].sort().map((k) => courses.get(k)),
    lastExam: exam?.name || '',
    lastResult: [outcome, outcome && cgpa !== null ? `CGPA ${cgpa}` : ''].filter(Boolean).join(', '),
    promotion: !move ? '' : move.result === 'completed' ? 'Completed the programme' : move.result === 'moved' ? `Yes, to semester ${move.toSemester}` : 'No',
  };
}

const CATEGORY = { general: 'General', obc: 'OBC', sc: 'SC', st: 'ST', ews: 'EWS', other: 'Other', undisclosed: '' };

/** What every certificate carries about the student. */
async function common(tenantId, s) {
  const parents = (await parentsOf(tenantId, [s])).get(String(s._id)) || {};
  return {
    name: fullName(s),
    admissionNumber: s.admissionNumber,
    gender: s.gender,
    dateOfBirth: ddmmyyyy(s.dateOfBirth),
    dateOfBirthWords: dateInWords(s.dateOfBirth),
    mother: parents.mother || '',
    // parentsOf repeats a lone mother as the guardian for board files; a certificate names her once.
    father: parents.father || (parents.guardian !== parents.mother && parents.guardian) || '',
    classLevel: s.classLevel,
    classWords: classInWords(s.classLevel),
    section: s.section,
    admissionDate: ddmmyyyy(s.admissionDate),
    academicYear: schoolYearOf(),
    category: CATEGORY[s.socialCategory] || '',
    nationality: s.govt?.nationality || 'Indian',
    apaarId: s.ids?.apaarId || '',
    pen: s.ids?.pen || '',
  };
}

const str = (v, max = 300) => String(v ?? '').trim().slice(0, max);

/**
 * The class a student was in on this day. Year end moves them up in March, but until the new
 * year starts in April they are still in the old class. Null when the record is already right.
 */
function classOn(promo, when) {
  if (!promo || promo.result === 'graduated') return null;
  if (when >= new Date(Date.UTC(Number(promo.academicYear.slice(0, 4)) + 1, 3, 1))) return null;
  return { classLevel: promo.fromClass, section: promo.fromSection };
}

// ——— Issue ———

/** Issue a certificate. With preview, return what it would say without issuing it or changing the student. */
async function issue(ctx, studentId, body = {}, { preview = false } = {}) {
  const tenantId = tenantOf(ctx);
  const type = String(body.type || '');
  if (!CERTIFICATE_TYPES.includes(type)) throw httpError(400, `Choose ${CERTIFICATE_TYPES.join(', ')}`);
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: oid(studentId, 'student') }).lean();
  if (!student) throw httpError(404, 'Student not found');

  const promo = await PromotionRecord.findOne({ rootAccountId: tenantId, studentId: student._id }).sort({ createdAt: -1 }).lean();
  let leaving = new Date();
  if (type === 'tc' && body.leavingDate) leaving = new Date(`${String(body.leavingDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(leaving.getTime())) throw httpError(400, 'Enter the leaving date');
  const thatDay = { ...student, ...classOn(promo, leaving) };
  const data = await common(tenantId, thatDay);
  const degree = await collegeStudy(tenantId, student);
  if (degree) Object.assign(data, { programme: degree.program.name, semester: degree.semester, classLevel: data.classLevel || degree.program.code });
  let duplicateOf = null;
  let studentUpdate = null;

  if (type === 'bonafide') {
    if (student.status !== 'enrolled') throw httpError(409, 'A bonafide certificate is only for students now studying here', 'NOT_ENROLLED');
    data.purpose = str(body.purpose, 200);
    if (!data.purpose) throw httpError(400, 'Say what the certificate is for (bank account, passport, scholarship and so on)');
  }

  if (type === 'character') {
    data.conduct = str(body.conduct, 60) || 'Good';
    data.remarks = str(body.remarks, 500);
    data.period = str(body.period, 100);
  }

  if (type === 'migration') {
    data.reason = str(body.reason, 200);
    data.board = str(body.board, 100);
    data.boardRollNumber = str(body.boardRollNumber, 40) || student.ids?.boardRegistrationNumber || '';
    data.yearOfPassing = str(body.yearOfPassing, 10);
    data.result = str(body.result, 60);
    if (!data.boardRollNumber || !data.yearOfPassing) throw httpError(400, 'Migration needs the board roll number and year of passing');
  }

  if (type === 'tc') {
    const original = await Certificate.findOne({ rootAccountId: tenantId, studentId: student._id, type: 'tc', status: 'issued', duplicateOf: null }).lean();
    if (body.duplicate) {
      if (!original) throw httpError(409, 'There is no transfer certificate to copy', 'NO_ORIGINAL');
      if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can issue a duplicate TC');
      const dup = await recordAndReturn(ctx, tenantId, student, 'tc', { ...original.data, duplicateReason: str(body.reason || body.duplicateReason, 200), issuedOriginallyAs: original.number }, original._id, null);
      return dup;
    }
    if (original) throw httpError(409, `A TC (${original.number}) has already been issued. Issue a duplicate instead.`, 'TC_EXISTS');
    data.reason = str(body.reason, 200);
    if (!data.reason) throw httpError(400, 'Give the reason for leaving');
    const due = await outstanding(tenantId, student._id);
    data.duesCleared = due === 0;
    if (due > 0 && !preview) {
      if (!isAdmin(ctx) || !str(body.overrideReason)) {
        throw httpError(409, `₹${(due / 100).toLocaleString('en-IN')} in fees is still due. The school admin can issue the TC anyway with a reason.`, 'DUES_PENDING');
      }
      data.duesNote = str(body.overrideReason, 300);
    }
    const att = await attendanceThisYear(tenantId, thatDay);
    data.leavingDate = ddmmyyyy(leaving);
    data.applicationDate = body.applicationDate ? ddmmyyyy(new Date(`${String(body.applicationDate).slice(0, 10)}T00:00:00Z`)) : data.leavingDate;
    data.firstAdmissionClass = str(body.firstAdmissionClass, 30);
    data.lastExam = str(body.lastExam, 120) || degree?.lastExam || (promo ? `Annual examination ${promo.academicYear}` : '');
    data.lastResult = promo ? promo.result : str(body.lastResult, 60) || degree?.lastResult || '';
    data.qualifiedForPromotion = promo ? (['promoted', 'compartment', 'graduated'].includes(promo.result) ? `Yes${promo.toClass ? `, to class ${promo.toClass}` : ''}` : 'No') : str(body.qualifiedForPromotion, 60) || degree?.promotion || '';
    data.subjects = degree ? degree.subjects : await subjectsOf(tenantId, student, att.classGroup);
    data.workingDays = body.workingDays !== undefined && body.workingDays !== '' ? Number(body.workingDays) : att.workingDays;
    data.daysPresent = body.daysPresent !== undefined && body.daysPresent !== '' ? Number(body.daysPresent) : att.daysPresent;
    data.feesPaidUpTo = str(body.feesPaidUpTo, 40);
    data.feeConcession = str(body.feeConcession, 100);
    data.games = str(body.games, 200);
    data.ncc = str(body.ncc, 200);
    data.conduct = str(body.conduct, 60) || 'Good';
    data.remarks = str(body.remarks, 500);
    data.prevStatus = student.status;
    // Someone who already passed out stays alumni; collecting the certificate later is not a transfer.
    const passedOut = student.status === 'alumni';
    studentUpdate = {
      status: passedOut || body.studentStatus === 'alumni' ? 'alumni' : 'transferred',
      leftDate: (passedOut && student.leftDate) || leaving,
    };
  }

  if (preview) return { type, number: 'Given when issued', data, issuedAt: new Date(), status: 'issued', duplicateOf: null, school: await profileFor(tenantId) };
  const cert = await recordAndReturn(ctx, tenantId, student, type, data, duplicateOf, studentUpdate);
  return cert;
}

async function recordAndReturn(ctx, tenantId, student, type, data, duplicateOf, studentUpdate) {
  let doc;
  try {
    // The number, the certificate and the student's status are saved together, so a refused one leaves no gap in the numbers.
    doc = await withTransaction(async (session) => {
      const [created] = await Certificate.create(
        [
          {
            type,
            number: await nextNumber(tenantId, type, session),
            studentId: student._id,
            data,
            verifyCode: crypto.randomBytes(9).toString('base64url'),
            duplicateOf,
            issuedBy: ctx.actorId,
            rootAccountId: tenantId,
            accountId: tenantId,
          },
        ],
        { session }
      );
      if (studentUpdate) await StudentRecord.updateOne({ rootAccountId: tenantId, _id: student._id }, { $set: studentUpdate }, { session });
      return created;
    });
  } catch (err) {
    if (err.code === 11000 && type === 'tc' && !duplicateOf) throw httpError(409, 'A TC has just been issued for this student. Reload the page to see it.', 'TC_EXISTS');
    throw err;
  }
  const { number } = doc;
  let accessError = false;
  if (studentUpdate) {
    try {
      await schoolAccess.endAccess({ tenantId, userId: student.userId, actorId: ctx.actorId });
    } catch (err) {
      // The certificate is out, so say what is left instead of failing the request.
      console.error('Could not end access for a student who left:', err.message);
      accessError = true;
    }
  }
  await recordAuditEvent({
    actorId: ctx.actorId,
    entityType: 'sis.certificate',
    entityId: doc._id,
    action: `sis.certificates.${type}_issued`,
    after: { number, studentId: student._id, duplicateOf, duesNote: data.duesNote },
    severity: data.duesNote || duplicateOf ? 'warning' : 'info',
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: tenantId,
  });
  require('./webhooks.service').emit(tenantId, 'certificate.issued', { certificateId: String(doc._id), type, number, studentId: String(student._id), admissionNumber: student.admissionNumber, duplicate: Boolean(duplicateOf) });
  return { ...(await withPrint(tenantId, doc.toObject())), ...(accessError ? { accessError } : {}) };
}

function verifyUrl(code) {
  const base = (process.env.FRONTEND_URL || process.env.PUBLIC_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  return `${base}/verify/${code}`;
}

async function withPrint(tenantId, cert) {
  const school = await profileFor(tenantId);
  return { ...cert, verifyUrl: verifyUrl(cert.verifyCode), school };
}

async function list(ctx, { studentId, type } = {}) {
  const tenantId = tenantOf(ctx);
  const f = { rootAccountId: tenantId };
  if (studentId) f.studentId = oid(studentId, 'student');
  if (type) f.type = String(type);
  return Certificate.find(f).sort({ issuedAt: -1 }).limit(500).select('-data.prevStatus').lean();
}

async function getOne(ctx, id) {
  const tenantId = tenantOf(ctx);
  const cert = await Certificate.findOne({ rootAccountId: tenantId, _id: oid(id, 'certificate') }).lean();
  if (!cert) throw httpError(404, 'Certificate not found');
  return withPrint(tenantId, cert);
}

/** Cancel a certificate (school admin). Cancelling an original TC puts the student back on the roll. */
async function cancel(ctx, id, { reason } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can cancel a certificate');
  if (!str(reason)) throw httpError(400, 'Give a reason for cancelling');
  const cert = await Certificate.findOneAndUpdate(
    { rootAccountId: tenantId, _id: oid(id, 'certificate'), status: 'issued' },
    { $set: { status: 'cancelled', cancelReason: str(reason, 500), cancelledAt: new Date() } },
    { returnDocument: 'after' }
  ).lean();
  if (!cert) throw httpError(404, 'Certificate not found or already cancelled');
  if (cert.type === 'tc' && !cert.duplicateOf) {
    await Certificate.updateMany({ rootAccountId: tenantId, duplicateOf: cert._id, status: 'issued' }, { $set: { status: 'cancelled', cancelReason: 'Original cancelled', cancelledAt: new Date() } });
    const back = await StudentRecord.findOneAndUpdate(
      { rootAccountId: tenantId, _id: cert.studentId },
      { $set: { status: cert.data?.prevStatus || 'enrolled', leftDate: null } },
      { returnDocument: 'after' }
    ).lean();
    if (back && !schoolAccess.GONE.includes(back.status)) await schoolAccess.restoreAccess({ tenantId, userId: back.userId, actorId: ctx.actorId });
  }
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.certificate', entityId: cert._id, action: 'sis.certificates.cancelled', after: { number: cert.number, reason }, severity: 'warning', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return cert;
}

/** Public check behind the QR code: enough to match the paper, nothing more. */
async function verify(code) {
  const c = String(code || '');
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(c)) throw httpError(404, 'No certificate matches this code');
  const cert = await Certificate.findOne({ verifyCode: c }).setOptions({ skipTenantScope: true }).lean();
  if (!cert) throw httpError(404, 'No certificate matches this code');
  const school = await profileFor(cert.rootAccountId);
  return {
    valid: cert.status === 'issued',
    status: cert.status,
    type: cert.type,
    number: cert.number,
    duplicate: Boolean(cert.duplicateOf),
    issuedAt: cert.issuedAt,
    cancelledAt: cert.cancelledAt,
    student: { name: cert.data?.name || '', admissionNumber: cert.data?.admissionNumber || '', classLevel: cert.data?.classLevel || '', dateOfBirth: cert.data?.dateOfBirth || '' },
    school: { name: school.name, address: school.address, udiseCode: school.udiseCode, affiliationNumber: school.affiliationNumber },
  };
}

module.exports = { issue, outstanding, list, getOne, cancel, verify, dateInWords, classInWords, numberWords };
