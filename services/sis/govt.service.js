/**
 * Government returns: the school profile, UDISE+ (SDMS student data and enrolment tables),
 * CBSE registration (classes 9 and 11) and LOC (classes 10 and 12), and APAAR ID tracking.
 * Office only (enforced in routes). Every query is scoped to the caller's school.
 */
const mongoose = require('mongoose');
const SchoolProfile = require('../../models/sis/schoolProfile.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const ConsentRecord = require('../../models/sis/consentRecord.model');
const DailyAttendance = require('../../models/sis/dailyAttendance.model');
const { recordAuditEvent } = require('../academicAudit.service');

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

const fullName = (p) => (p ? [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ') : '');
const ddmmyyyy = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}`;
};

// ——— School profile ———

const PROFILE_FIELDS = ['name', 'nameRegional', 'address', 'district', 'block', 'state', 'pincode', 'phone', 'email', 'website', 'udiseCode', 'board', 'affiliationNumber', 'schoolCode', 'management', 'recognitionNumber', 'principalName', 'logo'];

async function profileFor(tenantId) {
  const doc = await SchoolProfile.findOne({ rootAccountId: tenantId }).lean();
  if (doc) return doc;
  const Account = require('../../models/account.model');
  const acc = await Account.findById(tenantId).select('name').lean();
  return { ...new SchoolProfile().toObject(), _id: undefined, name: acc?.name || '' };
}

async function getProfile(ctx) {
  return profileFor(tenantOf(ctx));
}

async function saveProfile(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const set = {};
  for (const k of PROFILE_FIELDS) if (body[k] !== undefined) set[k] = body[k];
  if (set.logo && !/^data:image\/(png|jpeg|webp);base64,/.test(set.logo)) throw httpError(400, 'The logo must be a PNG, JPEG or WebP image');
  const doc = await SchoolProfile.findOneAndUpdate(
    { rootAccountId: tenantId },
    { $set: set, $setOnInsert: { rootAccountId: tenantId, accountId: tenantId } },
    { upsert: true, returnDocument: 'after', runValidators: true }
  ).lean();
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.school_profile', entityId: doc._id, action: 'sis.govt.profile_updated', after: { ...set, logo: set.logo ? '[image]' : undefined }, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return doc;
}

// ——— Shared lookups ———

async function enrolled(tenantId, { classLevel, section, classLevels } = {}) {
  const f = { rootAccountId: tenantId, status: 'enrolled' };
  if (classLevel) f.classLevel = String(classLevel);
  else if (classLevels) f.classLevel = { $in: classLevels };
  if (section) f.section = String(section);
  const list = await StudentRecord.find(f).select('-medical').lean();
  return list.sort(
    (a, b) =>
      String(a.classLevel).localeCompare(String(b.classLevel), undefined, { numeric: true }) ||
      String(a.section).localeCompare(String(b.section)) ||
      String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true }) ||
      a.firstName.localeCompare(b.firstName)
  );
}

/** Mother's, father's and guardian's names for each student. */
async function parentsOf(tenantId, students) {
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: students.map((s) => s._id) } }).lean();
  const gs = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) } }).lean();
  const g = new Map(gs.map((x) => [String(x._id), x]));
  const out = new Map();
  for (const l of links) {
    const who = g.get(String(l.guardianId));
    if (!who) continue;
    const k = String(l.studentId);
    const cur = out.get(k) || { mother: '', father: '', guardian: '', phone: '' };
    const name = [who.firstName, who.lastName].filter(Boolean).join(' ');
    if (l.relationship === 'mother' && !cur.mother) cur.mother = name;
    else if (l.relationship === 'father' && !cur.father) cur.father = name;
    else if (!cur.guardian) cur.guardian = name;
    if (!cur.phone && (l.isPrimary || !cur.phone)) cur.phone = who.phone || '';
    out.set(k, cur);
  }
  // A child with only a mother on file still has a parent for the father-or-guardian column.
  for (const cur of out.values()) {
    if (!cur.father && !cur.guardian && cur.mother) cur.guardian = cur.mother;
  }
  return out;
}

/** Days present in the previous school year (April to March), from the daily register. */
async function daysAttendedLastYear(tenantId, students, now = new Date()) {
  const y = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const from = new Date(Date.UTC(y - 1, 3, 1));
  const to = new Date(Date.UTC(y, 3, 1));
  const rows = await DailyAttendance.aggregate([
    { $match: { rootAccountId: tenantId, period: -1, date: { $gte: from, $lt: to } } },
    { $unwind: '$entries' },
    { $match: { 'entries.studentId': { $in: students.map((s) => s._id) }, 'entries.status': { $in: ['present', 'late', 'half_day'] } } },
    { $group: { _id: '$entries.studentId', days: { $sum: { $cond: [{ $eq: ['$entries.status', 'half_day'] }, 0.5, 1] } } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.days]));
}

// ——— UDISE+ ———

const UDISE_GENDER = { male: 'Male', female: 'Female', other: 'Transgender', undisclosed: '' };
const UDISE_CATEGORY = { general: 'General', obc: 'OBC', sc: 'SC', st: 'ST', ews: 'General', other: 'General', undisclosed: '' };
const yn = (b) => (b ? 'Yes' : 'No');

const UDISE_COLUMNS = [
  'Student PEN', 'APAAR ID', 'Student name', 'Gender', 'Date of birth', 'Mother’s name', 'Father’s name', 'Guardian’s name', 'Aadhaar (last 4)',
  'Address', 'Pincode', 'Mobile', 'Email', 'Mother tongue', 'Social category', 'Minority', 'Religion', 'BPL', 'AAY', 'EWS', 'CWSN', 'Impairment',
  'Indian national', 'Blood group', 'Admission number', 'Admission date', 'Class', 'Section', 'Roll number', 'Medium of instruction',
  'Days attended last year', 'Previous school',
];

/** What UDISE+ insists on; anything missing is listed so the office can fix it before upload. */
function udiseMissing(s, p) {
  const m = [];
  if (!s.dateOfBirth) m.push('Date of birth');
  if (!s.gender || s.gender === 'undisclosed') m.push('Gender');
  if (!s.socialCategory || s.socialCategory === 'undisclosed') m.push('Social category');
  if (!p.mother) m.push('Mother’s name');
  if (!p.father && !p.guardian) m.push('Father’s or guardian’s name');
  if (!s.address?.pincode) m.push('Pincode');
  if (!(s.contact?.phone || p.phone)) m.push('Mobile');
  if (!s.govt?.motherTongue) m.push('Mother tongue');
  if (!s.admissionDate) m.push('Admission date');
  return m;
}

async function udise(ctx, { classLevel, section } = {}) {
  const tenantId = tenantOf(ctx);
  const profile = await profileFor(tenantId);
  const students = await enrolled(tenantId, { classLevel, section });
  const parents = await parentsOf(tenantId, students);
  const days = await daysAttendedLastYear(tenantId, students);
  const rows = students.map((s) => {
    const p = parents.get(String(s._id)) || { mother: '', father: '', guardian: '', phone: '' };
    const g = s.govt || {};
    const a = s.address || {};
    return {
      studentId: s._id,
      name: fullName(s),
      classLevel: s.classLevel,
      section: s.section,
      missing: udiseMissing(s, p),
      values: [
        s.ids?.pen || '', s.ids?.apaarId || '', fullName(s).toUpperCase(), UDISE_GENDER[s.gender] || '', ddmmyyyy(s.dateOfBirth), p.mother, p.father, p.guardian, s.ids?.aadhaarLast4 || '',
        [a.line1, a.line2, a.city, a.district, a.state].filter(Boolean).join(', '), a.pincode || '', s.contact?.phone || p.phone, s.contact?.email || '', g.motherTongue || '',
        UDISE_CATEGORY[s.socialCategory] || '', yn(g.minority), g.religion || '', yn(g.bpl), yn(g.aay), yn(s.socialCategory === 'ews'), yn(g.cwsn), g.cwsn ? g.disabilityType || '' : '',
        yn((g.nationality || 'Indian').toLowerCase() === 'indian'), s.bloodGroup || '', s.admissionNumber, ddmmyyyy(s.admissionDate), s.classLevel, s.section, s.rollNumber || '', g.medium || '',
        days.get(String(s._id)) ?? '', s.previousSchool || '',
      ],
    };
  });

  // Enrolment tables for the school data capture form: class × gender, and class × social category.
  const byClass = new Map();
  for (const s of students) {
    const c = byClass.get(s.classLevel) || { classLevel: s.classLevel, total: 0, gender: { male: 0, female: 0, other: 0, undisclosed: 0 }, category: { general: 0, obc: 0, sc: 0, st: 0, ews: 0, other: 0, undisclosed: 0 }, cwsn: 0, minority: 0 };
    c.total += 1;
    c.gender[s.gender || 'undisclosed'] += 1;
    c.category[s.socialCategory || 'undisclosed'] += 1;
    if (s.govt?.cwsn) c.cwsn += 1;
    if (s.govt?.minority) c.minority += 1;
    byClass.set(s.classLevel, c);
  }
  return {
    school: { name: profile.name, udiseCode: profile.udiseCode },
    columns: UDISE_COLUMNS,
    rows,
    complete: rows.filter((r) => !r.missing.length).length,
    enrolment: [...byClass.values()].sort((a, b) => String(a.classLevel).localeCompare(String(b.classLevel), undefined, { numeric: true })),
    profileMissing: profile.udiseCode ? [] : ['UDISE+ code'],
  };
}

// ——— CBSE registration and LOC ———

const CBSE_TYPES = { registration: ['9', '11'], loc: ['10', '12'] };
const CBSE_GENDER = { male: 'M', female: 'F', other: 'T', undisclosed: '' };
const CBSE_CATEGORY = { general: 'GEN', ews: 'GEN', other: 'GEN', obc: 'OBC', sc: 'SC', st: 'ST', undisclosed: '' };
const CBSE_COLUMNS = ['S.No.', 'Class', 'Section', 'Roll no.', 'Candidate name', 'Mother’s name', 'Father’s/guardian’s name', 'Gender', 'Date of birth', 'Category', 'CWSN', 'Minority', 'APAAR ID', 'Registration no.', 'Subject 1', 'Subject 2', 'Subject 3', 'Subject 4', 'Subject 5', 'Subject 6', 'Subject 7'];

async function cbse(ctx, { type = 'registration', classLevel } = {}) {
  const tenantId = tenantOf(ctx);
  if (!CBSE_TYPES[type]) throw httpError(400, 'Choose registration or loc');
  const classes = classLevel ? [String(classLevel)] : CBSE_TYPES[type];
  const profile = await profileFor(tenantId);
  const students = await enrolled(tenantId, { classLevels: classes });
  const parents = await parentsOf(tenantId, students);
  const rows = students.map((s, i) => {
    const p = parents.get(String(s._id)) || {};
    const g = s.govt || {};
    const subjects = (g.boardSubjects || []).filter((x) => x.code);
    const missing = [];
    const warnings = [];
    if (!s.dateOfBirth) missing.push('Date of birth');
    if (!CBSE_GENDER[s.gender]) missing.push('Gender');
    if (!p.mother) missing.push('Mother’s name');
    if (!p.father && !p.guardian) missing.push('Father’s or guardian’s name');
    if (!CBSE_CATEGORY[s.socialCategory]) missing.push('Category');
    if (subjects.length < 5) missing.push(`Subjects (${subjects.length} of 5)`);
    if (type === 'loc' && !s.ids?.boardRegistrationNumber) missing.push('Registration number');
    if (!s.ids?.apaarId) warnings.push('No APAAR ID');
    return {
      studentId: s._id,
      name: fullName(s),
      classLevel: s.classLevel,
      section: s.section,
      missing,
      warnings,
      values: [
        i + 1, s.classLevel, s.section, s.rollNumber || '', fullName(s).toUpperCase(), (p.mother || '').toUpperCase(), (p.father || p.guardian || '').toUpperCase(),
        CBSE_GENDER[s.gender] || '', ddmmyyyy(s.dateOfBirth), CBSE_CATEGORY[s.socialCategory] || '', g.cwsn ? 'Y' : 'N', g.minority ? 'Y' : 'N', s.ids?.apaarId || '',
        s.ids?.boardRegistrationNumber || '', ...Array.from({ length: 7 }, (_, k) => subjects[k]?.code || ''),
      ],
    };
  });
  const profileMissing = [];
  if (!profile.affiliationNumber) profileMissing.push('CBSE affiliation number');
  if (!profile.schoolCode) profileMissing.push('CBSE school code');
  return { type, classes, school: { name: profile.name, affiliationNumber: profile.affiliationNumber, schoolCode: profile.schoolCode }, columns: CBSE_COLUMNS, rows, complete: rows.filter((r) => !r.missing.length).length, profileMissing };
}

// ——— APAAR ———

const APAAR_STATUSES = StudentRecord.APAAR_STATUSES;

async function latestConsents(tenantId, ids) {
  const recs = await ConsentRecord.find({ rootAccountId: tenantId, purpose: 'apaar_id', studentId: { $in: ids } }).sort({ decidedAt: -1 }).lean();
  const out = new Map();
  for (const r of recs) if (!out.has(String(r.studentId))) out.set(String(r.studentId), r.decision);
  return out;
}

async function apaar(ctx, { status, classLevel, section } = {}) {
  const tenantId = tenantOf(ctx);
  const students = await enrolled(tenantId, { classLevel, section });
  const consent = await latestConsents(tenantId, students.map((s) => s._id));
  const counts = Object.fromEntries(APAAR_STATUSES.map((s) => [s, 0]));
  const all = students.map((s) => {
    const stored = s.ids?.apaarStatus || 'not_started';
    const st = stored === 'not_started' && String(s.ids?.apaarId || '').replace(/\D/g, '').length === 12 ? 'linked' : stored;
    counts[st] += 1;
    return {
      studentId: s._id,
      name: fullName(s),
      admissionNumber: s.admissionNumber,
      classLevel: s.classLevel,
      section: s.section,
      pen: s.ids?.pen || '',
      apaarId: s.ids?.apaarId || '',
      status: st,
      note: s.ids?.apaarNote || '',
      updatedAt: s.ids?.apaarUpdatedAt || null,
      consent: consent.get(String(s._id)) || null,
    };
  });
  return { counts, total: students.length, rows: status ? all.filter((r) => r.status === status) : all };
}

async function applyApaar(ctx, tenantId, student, { status, apaarId, note }) {
  if (!APAAR_STATUSES.includes(status)) throw httpError(400, `Status must be one of ${APAAR_STATUSES.join(', ')}`);
  const id = String(apaarId || '').replace(/\D/g, '');
  if (status === 'linked' && id.length !== 12) throw httpError(400, 'A linked APAAR ID must be 12 digits');
  if (['refused', 'nogen'].includes(status) && !String(note || '').trim()) throw httpError(400, status === 'refused' ? 'Say why the family refused' : 'Give the reason the portal could not generate the ID');
  if (status === 'pending') {
    const c = (await latestConsents(tenantId, [student._id])).get(String(student._id));
    if (c !== 'granted') throw httpError(409, 'A parent must give APAAR consent before the ID is requested', 'CONSENT_NEEDED');
  }
  const before = { status: student.ids?.apaarStatus, apaarId: student.ids?.apaarId };
  const set = { 'ids.apaarStatus': status, 'ids.apaarNote': String(note || '').slice(0, 300), 'ids.apaarUpdatedAt': new Date() };
  if (status === 'linked') set['ids.apaarId'] = id;
  if (status === 'refused' || status === 'nogen' || status === 'not_started') set['ids.apaarId'] = '';
  if (status === 'linked') {
    const clash = await StudentRecord.exists({ rootAccountId: tenantId, _id: { $ne: student._id }, 'ids.apaarId': id });
    if (clash) throw httpError(409, 'Another student already has that APAAR ID', 'DUPLICATE_APAAR');
  }
  await StudentRecord.updateOne({ rootAccountId: tenantId, _id: student._id }, { $set: set }, { runValidators: true });
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.student', entityId: student._id, action: 'sis.govt.apaar_updated', before, after: { status, apaarId: set['ids.apaarId'] ?? before.apaarId }, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
}

async function setApaar(ctx, studentId, body = {}) {
  const tenantId = tenantOf(ctx);
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: oid(studentId, 'student') }).lean();
  if (!student) throw httpError(404, 'Student not found');
  await applyApaar(ctx, tenantId, student, body);
  return (await apaar(ctx, {})).rows.find((r) => String(r.studentId) === String(student._id));
}

/** Bulk update from the portal's download: rows of admission number (or PEN), APAAR ID, status, note. */
async function importApaar(ctx, { rows = [] } = {}) {
  const tenantId = tenantOf(ctx);
  if (!Array.isArray(rows) || rows.length > 5000) throw httpError(400, 'Send up to 5000 rows');
  if (!rows.length) throw httpError(400, 'The file has no rows');
  let updated = 0;
  const errors = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i] || {};
    const filter = { rootAccountId: tenantId };
    if (r.admissionNumber) filter.admissionNumber = String(r.admissionNumber).trim();
    else if (r.pen) filter['ids.pen'] = String(r.pen).trim();
    else {
      errors.push({ row: i + 1, message: 'Needs an admission number or PEN' });
      continue;
    }
    const student = await StudentRecord.findOne(filter).lean();
    if (!student) {
      errors.push({ row: i + 1, message: 'No student with that admission number or PEN' });
      continue;
    }
    const status = String(r.status || (r.apaarId ? 'linked' : '')).toLowerCase().replace(/\s+/g, '_');
    try {
      await applyApaar(ctx, tenantId, student, { status, apaarId: r.apaarId, note: r.note });
      updated += 1;
    } catch (err) {
      errors.push({ row: i + 1, message: err.message });
    }
  }
  return { updated, errors };
}

module.exports = { getProfile, saveProfile, profileFor, udise, cbse, apaar, setApaar, importApaar, parentsOf, ddmmyyyy, fullName };
