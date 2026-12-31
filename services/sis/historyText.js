/**
 * Puts the saved change entries of a student record into words for the Change history list.
 * Works from what each entry saved, so entries made before a wording change read the same as new ones.
 */
const StudentRecord = require('../../models/sis/studentRecord.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const dayText = require('../../utils/dayText');

// Ids and dates the system keeps for itself. They change along with something else that is shown.
const SKIP = new Set(['_id', '__v', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'rootAccountId', 'accountId', 'studentId', 'guardianId', 'ids.apaarUpdatedAt']);

/** The same words as the labels on the student record. */
const LABELS = {
  userId: 'Student login',
  photoFileId: 'Photo',
  nameRegional: 'Name in regional script',
  socialCategory: 'Category',
  leftDate: 'Date of leaving',
  classLevel: 'Class',
  classYear: 'School year',
  programId: 'Program',
  medical: 'Medical notes',
  'ids.apaarId': 'APAAR ID',
  'ids.apaarStatus': 'APAAR status',
  'ids.apaarNote': 'APAAR note',
  'ids.pen': 'PEN (UDISE+)',
  'ids.aadhaarLast4': 'Aadhaar (last 4 digits)',
  'govt.medium': 'Medium of instruction',
  'govt.bpl': 'BPL card',
  'govt.aay': 'Antyodaya (AAY) card',
  'govt.cwsn': 'Child with special needs',
  'govt.disabilityType': 'Type of impairment',
  'college.universityEnrollmentNumber': 'University enrolment number',
  'address.line1': 'Address',
  'address.line2': 'Address line 2',
  'address.city': 'City or village',
  'address.pincode': 'PIN code',
  isPrimary: 'Primary contact',
  canPickUp: 'Can pick up',
  livesWithStudent: 'Lives with student',
  receivesCommunication: 'Gets messages',
  canViewRecords: 'Sees records in app',
  isFeePayer: 'Pays fees',
};

const APAAR = { not_started: 'Not started', pending: 'Requested', linked: 'Linked', refused: 'Family refused', nogen: 'Could not generate' };
const VALUES = {
  gender: { undisclosed: 'Not stated' },
  socialCategory: { undisclosed: 'Not stated', obc: 'OBC', sc: 'SC', st: 'ST', ews: 'EWS' },
  status: { transferred: 'Transferred out' },
  'ids.apaarStatus': APAAR,
};
/** Fields picked from a list, saved as lower-case codes. */
const CODED = new Set([...Object.keys(VALUES), 'relationship']);

const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** "previousSchool" or "login_granted" as "Previous school" or "Login granted". */
const inWords = (code) => capital(String(code).replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
const labelOf = (path) => LABELS[path] || inWords(path.split('.').pop());

const isGroup = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !v._bsontype;
/** { address: { city: 'Pune' } } as { 'address.city': 'Pune' }. */
function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const path = prefix + k;
    if (SKIP.has(path)) continue;
    if (isGroup(v)) flatten(v, `${path}.`, out);
    else out[path] = v;
  }
  return out;
}

function show(path, v) {
  if (v === null || v === undefined || v === '') return '';
  if (path === 'college.semester' && v === 0) return '';
  if (v instanceof Date || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v))) return dayText(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map((x) => (isGroup(x) ? Object.entries(x).filter(([k, y]) => !SKIP.has(k) && y).map(([, y]) => y).join(' ') : String(x))).join(', ');
  if (CODED.has(path)) return VALUES[path]?.[v] || inWords(v);
  return String(v);
}

/** Only the fields that changed. An entry saved before a field existed counts as having its usual starting value. */
function changesBetween(before, after, { programs = new Map(), schema = StudentRecord.schema } = {}) {
  if (!before || !after) return [];
  const a = flatten(before);
  const b = flatten(after);
  const start = (path) => {
    const d = schema.path(path)?.options?.default;
    return typeof d === 'function' ? undefined : d;
  };
  const out = [];
  for (const path of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const was = a[path] === undefined ? start(path) : a[path];
    const now = b[path] === undefined ? start(path) : b[path];
    const field = labelOf(path);
    if (path === 'programId') {
      const name = (id) => (id ? programs.get(String(id)) || 'A program since deleted' : '');
      if (String(was || '') !== String(now || '')) out.push({ field, from: name(was), to: name(now) });
    } else if (path.startsWith('medical')) {
      // Medical notes are never copied into the history.
      if (String(was || '') !== String(now || '') && !out.some((c) => c.field === LABELS.medical)) out.push({ field: LABELS.medical, from: '', to: '', note: 'changed' });
    } else if (was?._bsontype || now?._bsontype) {
      if (String(was || '') !== String(now || '')) out.push({ field, from: '', to: '', note: !was ? 'added' : !now ? 'removed' : 'changed' });
    } else {
      const from = show(path, was);
      const to = show(path, now);
      if (from !== to) out.push({ field, from, to });
    }
  }
  return out;
}

const rupees = (paise) => `₹${(Number(paise || 0) / 100).toLocaleString('en-IN')}`;
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const PAPER_STATUS = { pending: 'Still to come', received: 'Received', verified: 'Checked' };
const paper = (b, a) => [a.type, PAPER_STATUS[a.status]].filter(Boolean).join(': ');
const YEAR_END = { promoted: 'promoted', detained: 'kept in the same class', compartment: 'to sit a resit exam', graduated: 'passed out' };
const semester = (b, a) => [a.term, a.backlogs ? count(a.backlogs, 'backlog') : '', a.reason].filter(Boolean).join(' · ');

/** What each kind of entry is called, and the line that goes beside it. */
const ENTRIES = {
  'sis.student.created': { text: 'Record created' },
  'sis.student.updated': { text: 'Details changed' },
  'sis.student.login_granted': { text: (b, a) => (a.created === false ? 'Existing login connected' : 'Student login created') },
  'sis.student.password_link_resent': {
    text: 'New link to set a password',
    detail: (b, a) => (a.sentTo ? (a.emailed === false ? `the email to ${a.sentTo} did not go out` : `sent to ${a.sentTo}`) : ''),
  },
  'sis.student.dues_reminder_sent': { text: 'Accountant asked to clear the fees', detail: (b, a) => (a.due ? `${rupees(a.due)} due` : '') },
  'sis.students.left_access_ended': { text: 'Login closed after leaving' },
  'sis.student.document_saved': { text: 'Paper saved', detail: paper },
  'sis.student.document_removed': { text: 'Paper removed', detail: paper },
  'sis.student.document_viewed': { text: 'Scan opened', detail: paper },
  'sis.student.photo_changed': { text: 'Photo changed' },
  'sis.student.photo_removed': { text: 'Photo removed' },
  'sis.fees.new_student_billed': { text: 'First fee bills made', detail: (b, a) => (a.bills ? `${count(a.bills, 'bill')}, ${rupees(a.total)}` : 'none billed') },
  'sis.govt.apaar_updated': { text: 'APAAR details changed' },
  'sis.exams.resit_passed': { text: 'Passed the resit exam', detail: (b, a) => a.exam || '' },
  'sis.exams.promotion_undone': {
    text: 'Year-end decision undone',
    detail: (b, a) => [YEAR_END[b.result] ? `was ${YEAR_END[b.result]}` : '', a.classLevel ? `back in class ${[a.classLevel, a.section].filter(Boolean).join('-')}` : ''].filter(Boolean).join(', '),
  },
  'sis.college.semester_moved': { text: (b, a) => (a.semester ? `Moved to semester ${a.semester}` : 'Moved to the next semester'), detail: semester },
  'sis.college.semester_stayed': { text: (b, a) => (a.semester ? `Kept in semester ${a.semester}` : 'Kept in the same semester'), detail: semester },
  'sis.college.semester_completed': { text: 'Completed the program', detail: semester },
  'sis.college.semester_move_undone': { text: 'Semester decision undone', detail: (b, a) => (a.semester ? `back in semester ${a.semester}` : '') },
  'sis.guardian.linked': { text: 'Parent or guardian added' },
  'sis.guardian.unlinked': { text: 'Parent or guardian removed' },
  'sis.guardian_link.updated': { text: 'Parent or guardian details changed' },
};

/** Saving a form without changing anything also leaves an entry. These are left out when nothing changed. */
const EDITS = new Set(['sis.student.updated', 'sis.guardian_link.updated']);

/** One saved entry as { text, detail, changes }. */
function describe(event, { programs = new Map(), guardians = new Map() } = {}) {
  const before = event.before || {};
  const after = event.after || {};
  const entry = ENTRIES[event.action] || { text: inWords(event.action.split('.').pop()) };
  let detail = entry.detail ? entry.detail(before, after) : '';
  let changes = [];
  if (event.action === 'sis.student.updated') changes = changesBetween(event.before, event.after, { programs });
  if (event.action === 'sis.govt.apaar_updated') {
    const ids = (x) => ({ ids: { apaarStatus: x.status, apaarId: x.apaarId } });
    changes = changesBetween(ids(before), ids(after));
  }
  if (event.entityType === 'sis.guardian_link') {
    const link = event.after || before;
    const who = guardians.get(String(link.guardianId));
    detail = [who, link.relationship && (who ? `(${link.relationship})` : inWords(link.relationship))].filter(Boolean).join(' ');
    if (event.action === 'sis.guardian_link.updated') changes = changesBetween(event.before, event.after, { schema: GuardianLink.schema });
  }
  return { text: typeof entry.text === 'function' ? entry.text(before, after) : entry.text, detail, changes };
}

module.exports = { describe, EDITS };
