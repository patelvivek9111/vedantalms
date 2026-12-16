/**
 * Spreadsheet import for student records and their guardians.
 *
 * Office staff export their existing register (Excel or Google Sheets) as CSV and
 * upload it. A preview (dry run) checks every row and says what would happen; the
 * apply step then creates new students, updates existing ones (matched by admission
 * number, only filling cells that are not blank) and links up to two guardians each
 * (matched by phone number within the school).
 *
 * Moving from another school system: pass `source: 'fedena'` or `source: 'entab'` and the
 * export from that system is read as it is (its column names, combined "batch" or class
 * names in Roman numerals, dates like 14-Aug-2014). Any column the file names differently
 * can be pointed at the right field with `mapping` ({ first_name: 'Student Given Name' }).
 * The preview lists which columns were understood and which were left out.
 */
const StudentRecord = require('../../models/sis/studentRecord.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const people = require('./people.service');
const { recordAuditEvent } = require('../academicAudit.service');

const MAX_ROWS = 5000;

const TEMPLATE_COLUMNS = [
  'admission_number',
  'first_name',
  'middle_name',
  'last_name',
  'date_of_birth',
  'gender',
  'category',
  'blood_group',
  'class',
  'section',
  'roll_number',
  'house',
  'status',
  'admission_date',
  'apaar_id',
  'pen',
  'aadhaar',
  'phone',
  'email',
  'address',
  'city',
  'district',
  'state',
  'pincode',
  'previous_school',
  'guardian1_name',
  'guardian1_relationship',
  'guardian1_phone',
  'guardian1_email',
  'guardian2_name',
  'guardian2_relationship',
  'guardian2_phone',
  'guardian2_email',
];

const TEMPLATE_EXAMPLE = [
  'ADM-2026-001', 'Asha', '', 'Rao', '14/08/2014', 'female', 'general', 'B+', '6', 'A', '12', 'Blue', 'enrolled',
  '01/04/2026', '', '', '', '', '', '"12, MG Road"', 'Pune', 'Pune', 'Maharashtra', '411001', '',
  'Meera Rao', 'mother', '9876543210', 'meera@example.com', 'Ravi Rao', 'father', '9876500000', '',
];

/** Header aliases seen in common Indian school registers. */
const ALIASES = {
  admission_number: ['admission_no', 'adm_no', 'admission_number', 'admno', 'sr_no', 'scholar_no', 'enrollment_no'],
  first_name: ['first_name', 'firstname', 'student_first_name', 'name'],
  middle_name: ['middle_name', 'middlename'],
  last_name: ['last_name', 'lastname', 'surname'],
  date_of_birth: ['date_of_birth', 'dob', 'birth_date'],
  category: ['category', 'social_category', 'caste_category'],
  class: ['class', 'grade', 'standard', 'class_level', 'std'],
  section: ['section', 'div', 'division'],
  roll_number: ['roll_number', 'roll_no', 'roll'],
  apaar_id: ['apaar_id', 'apaar'],
  pen: ['pen', 'udise_pen'],
  aadhaar: ['aadhaar', 'aadhar', 'aadhaar_no', 'aadhar_no'],
  phone: ['phone', 'mobile', 'student_phone'],
  email: ['email', 'student_email'],
  address: ['address', 'address_line1', 'address1'],
  city: ['city', 'village', 'town'],
  pincode: ['pincode', 'pin', 'pin_code'],
  guardian1_name: ['guardian1_name', 'mother_name', 'parent1_name', 'guardian_name'],
  guardian1_phone: ['guardian1_phone', 'mother_phone', 'parent1_phone', 'guardian_phone', 'parent_mobile'],
  guardian2_name: ['guardian2_name', 'father_name', 'parent2_name'],
  guardian2_phone: ['guardian2_phone', 'father_phone', 'parent2_phone'],
};

/**
 * What other school systems call the same columns. Fedena's student export and
 * Entab CampusCare's student master both use these names; staff can map any others.
 */
const SOURCE_ALIASES = {
  fedena: {
    admission_number: ['admission_no', 'admission_number'],
    first_name: ['first_name'],
    middle_name: ['middle_name'],
    last_name: ['last_name'],
    date_of_birth: ['date_of_birth'],
    admission_date: ['admission_date'],
    blood_group: ['blood_group'],
    category: ['student_category', 'category'],
    roll_number: ['roll_number', 'roll_no'],
    phone: ['phone1', 'phone2', 'mobile_phone', 'phone'],
    email: ['email'],
    address: ['address_line1', 'address_line_1'],
    city: ['city'],
    state: ['state'],
    pincode: ['pin_code', 'pincode'],
    guardian1_name: ['guardian_name', 'guardian_first_name', 'mother_name'],
    guardian1_relationship: ['guardian_relation', 'relation'],
    guardian1_phone: ['guardian_mobile_phone', 'guardian_mobile', 'guardian_phone', 'mother_mobile'],
    guardian1_email: ['guardian_email'],
    guardian2_name: ['father_name'],
    guardian2_phone: ['father_mobile', 'father_mobile_phone', 'father_phone'],
  },
  entab: {
    admission_number: ['admission_no', 'adm_no', 'admno', 'registration_no'],
    first_name: ['student_name', 'name', 'first_name'],
    last_name: ['last_name', 'surname'],
    date_of_birth: ['dob', 'date_of_birth', 'birth_date'],
    admission_date: ['doa', 'date_of_admission', 'admission_date'],
    class: ['class', 'class_name', 'present_class'],
    section: ['section', 'sec'],
    roll_number: ['roll_no', 'rollno'],
    category: ['category', 'caste_category'],
    house: ['house', 'house_name'],
    phone: ['sms_no', 'mobile_no', 'student_mobile', 'phone'],
    email: ['email', 'email_id'],
    address: ['address', 'present_address', 'correspondence_address'],
    city: ['city'],
    state: ['state'],
    pincode: ['pin', 'pincode', 'pin_code'],
    guardian1_name: ['mother_name', 'mothers_name'],
    guardian1_phone: ['mother_mobile', 'mother_mobile_no', 'mothers_mobile', 'mother_phone'],
    guardian1_email: ['mother_email', 'mother_email_id'],
    guardian2_name: ['father_name', 'fathers_name'],
    guardian2_phone: ['father_mobile', 'father_mobile_no', 'fathers_mobile', 'father_phone'],
    guardian2_email: ['father_email', 'father_email_id'],
  },
};
const SOURCES = ['mysl8te', ...Object.keys(SOURCE_ALIASES)];

const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
/** "Class VI", "Grade 6", "Std. 6th" and "VI" all become "6". Nursery, LKG and so on stay as written. */
function cleanClass(v) {
  const t = String(v || '').trim().replace(/^(class|grade|std\.?|standard)\s*/i, '');
  if (ROMAN[t.toLowerCase()]) return String(ROMAN[t.toLowerCase()]);
  const m = /^(\d{1,2})(st|nd|rd|th)?$/i.exec(t);
  return m ? m[1] : t;
}
/** Fedena puts class and section in one "batch" cell: "Grade 6 - A", "6-A", "Class VI A". */
function splitBatch(v) {
  const t = String(v || '').trim().replace(/\s+\d{4}(\s*-\s*\d{2,4})?$/, '');
  const m = /^(.*?)(?:\s*[-/]\s*|\s+)([A-Za-z])$/.exec(t);
  if (m && m[1]) return { classLevel: cleanClass(m[1]), section: m[2].toUpperCase() };
  return { classLevel: cleanClass(t), section: '' };
}
const normHeader = (h) => String(h || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/**
 * Rewrite one row from another system into this importer's own column names.
 * Our own names in the file always win; then the staff's mapping; then the source's names.
 */
function fromSource(raw, source, mapping) {
  const aliases = SOURCE_ALIASES[source] || {};
  const out = { ...raw };
  const used = new Set();
  const pick = (key, list) => {
    for (const col of list) {
      if (raw[col] != null && String(raw[col]).trim() !== '') {
        used.add(col);
        return String(raw[col]).trim();
      }
    }
    return '';
  };
  for (const key of TEMPLATE_COLUMNS) {
    if (raw[key] != null && String(raw[key]).trim() !== '') {
      used.add(key);
      continue;
    }
    const mapped = mapping && mapping[key] ? normHeader(mapping[key]) : '';
    const v = (mapped && pick(key, [mapped])) || pick(key, aliases[key] || []);
    if (v) out[key] = v;
  }
  if (source === 'fedena' && !out.class && (raw.batch || raw.batch_name || raw.course_batch)) {
    const b = splitBatch(raw.batch || raw.batch_name || raw.course_batch);
    used.add(raw.batch ? 'batch' : raw.batch_name ? 'batch_name' : 'course_batch');
    out.class = b.classLevel;
    if (!out.section && b.section) out.section = b.section;
  }
  if (source !== 'mysl8te' && out.class) out.class = cleanClass(out.class);
  // Entab exports one full "Student Name" cell.
  if (source === 'entab' && out.first_name && !raw.last_name && !raw.first_name && /\s/.test(out.first_name)) {
    const parts = out.first_name.split(/\s+/);
    out.first_name = parts[0];
    out.middle_name = out.middle_name || (parts.length > 2 ? parts.slice(1, -1).join(' ') : '');
    out.last_name = parts.length > 1 ? parts[parts.length - 1] : '';
  }
  if (out.guardian2_name && (raw.father_name || raw.fathers_name) && !out.guardian2_relationship) out.guardian2_relationship = 'father';
  if (out.guardian1_name && (raw.mother_name || raw.mothers_name) && !out.guardian1_relationship) out.guardian1_relationship = 'mother';
  return { row: out, used };
}

/** RFC 4180 CSV: quoted cells may hold commas, quotes ("") and line breaks. */
function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  if (!nonEmpty.length) return [];
  const headers = nonEmpty[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  return nonEmpty.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = String(r[idx] ?? '').trim();
    });
    return obj;
  });
}

function cellOf(raw, key) {
  for (const k of ALIASES[key] || [key]) {
    if (raw[k] != null && String(raw[k]).trim() !== '') return String(raw[k]).trim();
  }
  return '';
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** Accepts YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY and DD-Mon-YYYY (Indian registers use day first). */
function parseDate(value) {
  if (!value) return { value: undefined };
  let y;
  let m;
  let d;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(value);
  if (match) [, y, m, d] = match;
  else {
    match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
    if (match) [, d, m, y] = match;
  }
  if (!match) {
    match = /^(\d{1,2})[\s/.-]([A-Za-z]{3})[A-Za-z]*[\s/.,-]+(\d{4})$/.exec(value);
    if (match && MONTHS[match[2].toLowerCase()]) [, d, , y] = match, (m = MONTHS[match[2].toLowerCase()]);
    else match = null;
  }
  if (!match) return { error: `Date "${value}" should be DD/MM/YYYY` };
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCDate() !== Number(d) || date.getUTCMonth() !== Number(m) - 1) return { error: `Date "${value}" does not exist` };
  return { value: date };
}

const lower = (v) => (v ? v.toLowerCase().trim() : '');
const digits = (v) => String(v || '').replace(/\D/g, '');

function splitName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function mapGender(v) {
  const g = lower(v);
  if (!g) return undefined;
  if (['f', 'female', 'girl'].includes(g)) return 'female';
  if (['m', 'male', 'boy'].includes(g)) return 'male';
  if (['other', 'o', 'transgender', 't'].includes(g)) return 'other';
  return 'invalid';
}

function mapRelationship(v, fallback) {
  const r = lower(v) || fallback;
  if (['mom', 'mummy', 'maa'].includes(r)) return 'mother';
  if (['dad', 'papa', 'pita'].includes(r)) return 'father';
  return r;
}

/** Turn one spreadsheet row into a student body and guardian list, or a list of problems. */
function buildRow(raw) {
  const errors = [];
  const student = {};
  const set = (key, value) => {
    if (value !== undefined && value !== '') student[key] = value;
  };

  // A blank admission number is fine: the new student gets the school's next number on import.
  set('admissionNumber', cellOf(raw, 'admission_number'));

  let first = cellOf(raw, 'first_name');
  let last = cellOf(raw, 'last_name');
  if (first && !last && !raw.first_name && !raw.firstname && /\s/.test(first)) {
    ({ firstName: first, lastName: last } = splitName(first));
  }
  set('firstName', first);
  set('middleName', cellOf(raw, 'middle_name'));
  set('lastName', last);

  for (const [key, col] of [
    ['dateOfBirth', 'date_of_birth'],
    ['admissionDate', 'admission_date'],
  ]) {
    const parsed = parseDate(cellOf(raw, col));
    if (parsed.error) errors.push(parsed.error);
    else set(key, parsed.value);
  }

  const gender = mapGender(cellOf(raw, 'gender'));
  if (gender === 'invalid') errors.push(`Gender "${cellOf(raw, 'gender')}" should be female, male or other`);
  else set('gender', gender);

  const category = lower(cellOf(raw, 'category'));
  if (category) {
    if (StudentRecord.SOCIAL_CATEGORIES.includes(category)) set('socialCategory', category);
    else errors.push(`Category "${category}" should be one of ${StudentRecord.SOCIAL_CATEGORIES.join(', ')}`);
  }
  const status = lower(cellOf(raw, 'status'));
  if (status) {
    if (StudentRecord.STUDENT_STATUSES.includes(status)) set('status', status);
    else errors.push(`Status "${status}" should be one of ${StudentRecord.STUDENT_STATUSES.join(', ')}`);
  }

  set('bloodGroup', cellOf(raw, 'blood_group').toUpperCase());
  set('classLevel', cellOf(raw, 'class'));
  set('section', cellOf(raw, 'section').toUpperCase());
  set('rollNumber', cellOf(raw, 'roll_number'));
  set('house', cellOf(raw, 'house'));
  set('previousSchool', cellOf(raw, 'previous_school'));

  const ids = {};
  const apaar = digits(cellOf(raw, 'apaar_id'));
  if (apaar) {
    if (apaar.length === 12) ids.apaarId = apaar;
    else errors.push('APAAR ID must be 12 digits');
  }
  const pen = digits(cellOf(raw, 'pen'));
  if (pen) ids.pen = pen;
  const aadhaar = digits(cellOf(raw, 'aadhaar'));
  if (aadhaar) ids.aadhaar = aadhaar; // people.service keeps only the last 4 digits
  if (Object.keys(ids).length) student.ids = ids;

  const contact = {};
  if (cellOf(raw, 'phone')) contact.phone = cellOf(raw, 'phone');
  if (cellOf(raw, 'email')) contact.email = cellOf(raw, 'email');
  if (Object.keys(contact).length) student.contact = contact;

  const address = {};
  for (const [key, col] of [
    ['line1', 'address'],
    ['city', 'city'],
    ['district', 'district'],
    ['state', 'state'],
    ['pincode', 'pincode'],
  ]) {
    if (cellOf(raw, col)) address[key] = cellOf(raw, col);
  }
  if (Object.keys(address).length) student.address = address;

  const guardians = [];
  for (const [n, fallback] of [
    [1, 'guardian'],
    [2, 'guardian'],
  ]) {
    const name = cellOf(raw, `guardian${n}_name`);
    const phone = cellOf(raw, `guardian${n}_phone`);
    if (!name && !phone) continue;
    if (!name) {
      errors.push(`Guardian ${n} has a phone number but no name`);
      continue;
    }
    // Columns named mother_* / father_* imply the relationship.
    let implied = fallback;
    if (n === 1 && raw.mother_name) implied = 'mother';
    if (n === 2 && raw.father_name) implied = 'father';
    const relationship = mapRelationship(cellOf(raw, `guardian${n}_relationship`), implied);
    if (!GuardianLink.RELATIONSHIPS.includes(relationship)) {
      errors.push(`Guardian ${n} relationship "${relationship}" should be one of ${GuardianLink.RELATIONSHIPS.join(', ')}`);
      continue;
    }
    guardians.push({
      ...splitName(name),
      phone,
      email: cellOf(raw, `guardian${n}_email`),
      relationship,
    });
  }

  return { student, guardians, errors };
}

async function importStudents(ctx, { csvText, rows, dryRun = true, source = 'mysl8te', mapping } = {}) {
  if (!SOURCES.includes(source)) {
    const err = new Error(`Source should be one of ${SOURCES.join(', ')}`);
    err.status = 400;
    throw err;
  }
  const original = Array.isArray(rows) && rows.length ? rows : parseCsv(csvText);
  const headers = [...new Set(original.flatMap((r) => Object.keys(r)))];
  const usedCols = new Set();
  const cleanMap = mapping && typeof mapping === 'object' ? Object.fromEntries(Object.entries(mapping).filter(([k, v]) => TEMPLATE_COLUMNS.includes(k) && typeof v === 'string' && v.trim())) : null;
  const parsed = original.map((raw) => {
    const { row, used } = fromSource(raw, source, cleanMap);
    used.forEach((c) => usedCols.add(c));
    return row;
  });
  for (const h of headers) if (TEMPLATE_COLUMNS.includes(h) || Object.values(ALIASES).some((list) => list.includes(h))) usedCols.add(h);
  const columns = { understood: headers.filter((h) => usedCols.has(h)), leftOut: headers.filter((h) => !usedCols.has(h)) };
  if (!parsed.length) {
    const err = new Error('The file has no rows. Keep the header row and add one student per row.');
    err.status = 400;
    throw err;
  }
  if (parsed.length > MAX_ROWS) {
    const err = new Error(`Import up to ${MAX_ROWS} students at a time; this file has ${parsed.length}.`);
    err.status = 400;
    throw err;
  }

  const tenantId = ctx.tenantId;
  const built = parsed.map((raw, i) => ({ line: i + 2, ...buildRow(raw) }));

  // Admission numbers must be unique within the file.
  const seen = new Map();
  for (const r of built) {
    const adm = r.student.admissionNumber;
    if (!adm) continue;
    if (seen.has(adm)) r.errors.push(`Admission number also used on line ${seen.get(adm)}`);
    else seen.set(adm, r.line);
  }

  const existing = await StudentRecord.find({ rootAccountId: tenantId, admissionNumber: { $in: [...seen.keys()] } })
    .select('_id admissionNumber')
    .lean();
  const existingByAdm = new Map(existing.map((s) => [s.admissionNumber, s]));

  for (const r of built) {
    const match = existingByAdm.get(r.student.admissionNumber);
    r.action = r.errors.length ? 'error' : match ? 'update' : 'create';
    if (match) r.studentId = String(match._id);
    if (r.action === 'create' && !r.student.firstName) {
      r.errors.push('First name is missing');
      r.action = 'error';
    }
    if (r.action !== 'error') {
      // Catch model-level problems (lengths, formats) in the preview too.
      const probe = new StudentRecord({ firstName: 'x', admissionNumber: 'probe', ...r.student, ids: { ...(r.student.ids || {}), aadhaar: undefined } });
      const invalid = probe.validateSync();
      if (invalid) {
        r.errors.push(...Object.values(invalid.errors).map((e) => e.message));
        r.action = 'error';
      }
    }
  }

  const summary = {
    rows: built.length,
    create: built.filter((r) => r.action === 'create').length,
    update: built.filter((r) => r.action === 'update').length,
    errors: built.filter((r) => r.action === 'error').length,
    guardians: built.filter((r) => r.action !== 'error').reduce((n, r) => n + r.guardians.length, 0),
  };
  const report = built.map((r) => ({
    line: r.line,
    admissionNumber: r.student.admissionNumber || (r.action === 'create' ? 'New number' : ''),
    name: [r.student.firstName, r.student.lastName].filter(Boolean).join(' '),
    action: r.action,
    guardians: r.guardians.length,
    errors: r.errors,
  }));

  if (dryRun) return { dryRun: true, source, columns, summary, rows: report };

  const results = { created: 0, updated: 0, guardiansLinked: 0, loginsLinked: 0, failed: 0 };
  for (const r of built) {
    if (r.action === 'error') continue;
    const out = report.find((x) => x.line === r.line);
    try {
      let studentId = r.studentId;
      if (r.action === 'create') {
        const created = await people.createStudent(ctx, r.student);
        studentId = String(created._id);
        out.admissionNumber = created.admissionNumber;
        results.created += 1;
      } else {
        await people.updateStudent(ctx, studentId, r.student);
        results.updated += 1;
      }
      // A student login with the same email is linked to the record straight away.
      if (await people.autoLinkLoginByEmail(ctx, studentId)) results.loginsLinked += 1;
      const hasPrimary = await GuardianLink.exists({ rootAccountId: tenantId, studentId, isPrimary: true });
      for (const [idx, g] of r.guardians.entries()) {
        const found = g.phone ? await Guardian.findOne({ rootAccountId: tenantId, phone: g.phone }).select('_id').lean() : null;
        if (found && (await GuardianLink.exists({ rootAccountId: tenantId, studentId, guardianId: found._id }))) continue;
        const body = found
          ? { guardianId: found._id, relationship: g.relationship }
          : { guardian: { firstName: g.firstName, lastName: g.lastName, phone: g.phone, email: g.email }, link: { relationship: g.relationship } };
        if (!hasPrimary && idx === 0) (body.link || body).isPrimary = true;
        await people.addGuardian(ctx, studentId, body);
        results.guardiansLinked += 1;
      }
      out.result = 'done';
    } catch (err) {
      results.failed += 1;
      out.result = 'failed';
      out.errors = [err.message];
    }
  }

  await recordAuditEvent({
    actorId: ctx.actorId,
    entityType: 'sis.student_import',
    entityId: `${Date.now()}`,
    action: 'sis.student.imported',
    after: { source, summary, results },
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: tenantId,
  });

  return { dryRun: false, source, columns, summary, results, rows: report };
}

function templateCsv() {
  return `${TEMPLATE_COLUMNS.join(',')}\n${TEMPLATE_EXAMPLE.join(',')}\n`;
}

module.exports = { importStudents, parseCsv, parseDate, buildRow, templateCsv, fromSource, cleanClass, splitBatch, TEMPLATE_COLUMNS, SOURCES, MAX_ROWS };
