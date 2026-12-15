/**
 * OneRoster 1.2 CSV export (bulk), so a school can roster another learning tool
 * (a reading app, a maths platform) from MySl8te without typing classes in again.
 *
 * What goes in the zip: manifest, orgs (the school), academicSessions (one school year
 * per academic year in use), courses (one per class level and per class level + subject),
 * classes (a homeroom per section and one per subject taught), users (students and
 * teachers, guardians if asked), roles and enrollments.
 *
 * Privacy: school admin only, every export audited. Emails and phone numbers are left
 * out unless the admin asks for them, and guardians only when asked. No dates of birth,
 * category, health or ID numbers (Aadhaar, APAAR) ever go in.
 */
const crypto = require('crypto');
const JSZip = require('jszip');
const mongoose = require('mongoose');
const StudentRecord = require('../../models/sis/studentRecord.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const SchoolProfile = require('../../models/sis/schoolProfile.model');
const User = require('../../models/user.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Stable ids: the same record always gets the same sourcedId across exports. */
const sid = (kind, ...parts) => `${kind}-${crypto.createHash('sha1').update(parts.map(String).join('|')).digest('hex').slice(0, 24)}`;

const cell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (header, rows) => `${[header.join(','), ...rows.map((r) => header.map((h) => cell(r[h])).join(','))].join('\r\n')}\r\n`;

/** OneRoster grade codes: Nursery and LKG are PK, UKG is KG, classes 1 to 12 are 01 to 12. */
function gradeCode(classLevel) {
  const t = String(classLevel || '').trim().toLowerCase();
  if (/^(nursery|pre-?nursery|playgroup|pg|lkg|pp1|pre-?primary ?1)$/.test(t)) return 'PK';
  if (/^(ukg|kg|kindergarten|pp2|pre-?primary ?2)$/.test(t)) return 'KG';
  const n = Number(t);
  if (Number.isInteger(n) && n >= 1 && n <= 12) return String(n).padStart(2, '0');
  return 'Other';
}

/** "2026-27" runs 1 April 2026 to 31 March 2027; OneRoster's schoolYear is the ending year. */
function sessionOf(academicYear) {
  const m = /^(\d{4})/.exec(String(academicYear || ''));
  const y = m ? Number(m[1]) : new Date().getUTCFullYear();
  return { start: `${y}-04-01`, end: `${y + 1}-03-31`, schoolYear: String(y + 1) };
}

const HEAD = {
  orgs: ['sourcedId', 'status', 'dateLastModified', 'name', 'type', 'identifier', 'parentSourcedId'],
  academicSessions: ['sourcedId', 'status', 'dateLastModified', 'title', 'type', 'startDate', 'endDate', 'parentSourcedId', 'schoolYear'],
  courses: ['sourcedId', 'status', 'dateLastModified', 'schoolYearSourcedId', 'title', 'courseCode', 'grades', 'orgSourcedId', 'subjects', 'subjectCodes'],
  classes: ['sourcedId', 'status', 'dateLastModified', 'title', 'grades', 'courseSourcedId', 'classCode', 'classType', 'location', 'schoolSourcedId', 'termSourcedIds', 'subjects', 'subjectCodes', 'periods'],
  users: ['sourcedId', 'status', 'dateLastModified', 'enabledUser', 'username', 'userIds', 'givenName', 'familyName', 'middleName', 'identifier', 'email', 'sms', 'phone', 'agentSourcedIds', 'grades', 'password', 'userMasterIdentifier', 'resourceSourcedIds', 'preferredGivenName', 'preferredMiddleName', 'preferredFamilyName', 'primaryOrgSourcedId', 'pronouns'],
  roles: ['sourcedId', 'status', 'dateLastModified', 'userSourcedId', 'roleType', 'role', 'beginDate', 'endDate', 'orgSourcedId', 'userProfileSourcedId'],
  enrollments: ['sourcedId', 'status', 'dateLastModified', 'classSourcedId', 'schoolSourcedId', 'userSourcedId', 'role', 'primary', 'beginDate', 'endDate'],
};
const FILES = ['academicSessions', 'categories', 'classes', 'classResources', 'courses', 'courseResources', 'demographics', 'enrollments', 'lineItemLearningObjectiveIds', 'lineItems', 'lineItemScoreScales', 'orgs', 'resources', 'resultLearningObjectiveIds', 'results', 'resultScoreScales', 'roles', 'scoreScales', 'userProfiles', 'userResources', 'users'];

async function buildRoster(ctx, { academicYear, guardians = false, contact = false } = {}) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  if (permissionRole(ctx.user) !== 'admin') throw httpError(403, 'Only the school admin can export rosters');
  const tenantId = new mongoose.Types.ObjectId(String(ctx.tenantId));

  const profile = await SchoolProfile.findOne({ rootAccountId: tenantId }).select('name udiseCode').lean();
  const allClasses = await ClassGroup.find({ rootAccountId: tenantId, active: { $ne: false } }).lean();
  const year = academicYear ? String(academicYear) : allClasses.map((c) => c.academicYear).sort().pop();
  if (!year) throw httpError(409, 'Set up classes for the year first');
  const classes = allClasses.filter((c) => c.academicYear === year);
  const subjects = await ClassSubject.find({ rootAccountId: tenantId, classGroupId: { $in: classes.map((c) => c._id) } }).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled' }).select('admissionNumber firstName middleName lastName classLevel section userId contact').lean();
  const teacherIds = [...new Set([...subjects.map((s) => s.teacherId), ...classes.map((c) => c.classTeacherId)].filter(Boolean).map(String))];
  const teachers = await User.find({ _id: { $in: teacherIds }, rootAccountId: tenantId }).select('firstName lastName email').setOptions({ skipTenantScope: true }).lean();
  const logins = await User.find({ _id: { $in: students.map((s) => s.userId).filter(Boolean) }, rootAccountId: tenantId }).select('email').setOptions({ skipTenantScope: true }).lean();
  const loginEmail = new Map(logins.map((u) => [String(u._id), u.email]));

  const org = sid('org', tenantId);
  const sess = sessionOf(year);
  const session = sid('ses', tenantId, year);
  const out = { orgs: [], academicSessions: [], courses: [], classes: [], users: [], roles: [], enrollments: [] };
  out.orgs.push({ sourcedId: org, status: 'active', name: profile?.name || 'School', type: 'school', identifier: profile?.udiseCode || '' });
  out.academicSessions.push({ sourcedId: session, status: 'active', title: year, type: 'schoolYear', startDate: sess.start, endDate: sess.end, schoolYear: sess.schoolYear });

  const courseFor = new Map();
  const course = (key, title, grade, subject = '') => {
    if (!courseFor.has(key)) {
      const id = sid('crs', tenantId, year, key);
      courseFor.set(key, id);
      out.courses.push({ sourcedId: id, status: 'active', schoolYearSourcedId: session, title, courseCode: key, grades: grade, orgSourcedId: org, subjects: subject });
    }
    return courseFor.get(key);
  };

  const studentId = (s) => sid('usr', 'student', s._id);
  const teacherId = (id) => sid('usr', 'staff', id);
  const bySection = new Map();
  for (const s of students) {
    const k = `${s.classLevel}|${(s.section || '').toUpperCase()}`;
    if (!bySection.has(k)) bySection.set(k, []);
    bySection.get(k).push(s);
  }
  const enrol = (classSid, userSid, role, primary = false) =>
    out.enrollments.push({ sourcedId: sid('enr', classSid, userSid, role), status: 'active', classSourcedId: classSid, schoolSourcedId: org, userSourcedId: userSid, role, primary: primary ? 'true' : 'false', beginDate: sess.start, endDate: sess.end });

  for (const c of classes) {
    const grade = gradeCode(c.classLevel);
    const label = c.section ? `${c.classLevel}-${c.section}` : c.classLevel;
    const home = sid('cls', c._id, 'homeroom');
    out.classes.push({ sourcedId: home, status: 'active', title: `Class ${label}`, grades: grade, courseSourcedId: course(`CLASS-${c.classLevel}`, `Class ${c.classLevel}`, grade), classCode: label, classType: 'homeroom', location: c.room || '', schoolSourcedId: org, termSourcedIds: session });
    const kids = bySection.get(`${c.classLevel}|${(c.section || '').toUpperCase()}`) || [];
    for (const s of kids) enrol(home, studentId(s), 'student');
    if (c.classTeacherId) enrol(home, teacherId(c.classTeacherId), 'teacher', true);
    for (const sub of subjects.filter((x) => String(x.classGroupId) === String(c._id))) {
      const id = sid('cls', sub._id);
      out.classes.push({ sourcedId: id, status: 'active', title: `${sub.subject} (${label})`, grades: grade, courseSourcedId: course(`${c.classLevel}-${sub.code || sub.subject}`, `${sub.subject}, Class ${c.classLevel}`, grade, sub.subject), classCode: `${label}-${sub.code || sub.subject}`.slice(0, 64), classType: 'scheduled', location: c.room || '', schoolSourcedId: org, termSourcedIds: session, subjects: sub.subject, subjectCodes: sub.code || '' });
      for (const s of kids) enrol(id, studentId(s), 'student');
      if (sub.teacherId) enrol(id, teacherId(sub.teacherId), 'teacher', true);
    }
  }

  const agents = new Map();
  if (guardians) {
    const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: students.map((s) => s._id) }, receivesCommunication: { $ne: false } }).lean();
    const gs = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) } }).select('firstName lastName email phone').lean();
    const gMap = new Map(gs.map((g) => [String(g._id), g]));
    const gKids = new Map();
    for (const l of links) {
      const g = gMap.get(String(l.guardianId));
      if (!g) continue;
      const gid = sid('usr', 'guardian', g._id);
      const kid = sid('usr', 'student', l.studentId);
      agents.set(kid, [...(agents.get(kid) || []), gid]);
      gKids.set(gid, { g, kids: [...(gKids.get(gid)?.kids || []), kid], rel: l.relationship });
    }
    for (const [gid, { g, kids, rel }] of gKids) {
      out.users.push({ sourcedId: gid, status: 'active', enabledUser: 'true', username: contact && g.email ? g.email : gid, givenName: g.firstName, familyName: g.lastName || '', email: contact ? g.email || '' : '', phone: contact ? g.phone || '' : '', agentSourcedIds: kids.join(','), primaryOrgSourcedId: org });
      out.roles.push({ sourcedId: sid('rol', gid), status: 'active', userSourcedId: gid, roleType: 'primary', role: ['mother', 'father', 'parent'].includes(rel) ? 'parent' : 'guardian', orgSourcedId: org });
    }
  }
  for (const s of students) {
    const id = studentId(s);
    const email = s.userId ? loginEmail.get(String(s.userId)) || '' : '';
    out.users.push({ sourcedId: id, status: 'active', enabledUser: 'true', username: contact && email ? email : s.admissionNumber, identifier: s.admissionNumber, givenName: s.firstName, familyName: s.lastName || '', middleName: s.middleName || '', email: contact ? email || s.contact?.email || '' : '', grades: gradeCode(s.classLevel), agentSourcedIds: (agents.get(id) || []).join(','), primaryOrgSourcedId: org });
    out.roles.push({ sourcedId: sid('rol', id), status: 'active', userSourcedId: id, roleType: 'primary', role: 'student', orgSourcedId: org });
  }
  for (const t of teachers) {
    const id = teacherId(t._id);
    out.users.push({ sourcedId: id, status: 'active', enabledUser: 'true', username: contact ? t.email : id, givenName: t.firstName, familyName: t.lastName || '', email: contact ? t.email : '', primaryOrgSourcedId: org });
    out.roles.push({ sourcedId: sid('rol', id), status: 'active', userSourcedId: id, roleType: 'primary', role: 'teacher', orgSourcedId: org });
  }

  const manifest = [
    { propertyName: 'manifest.version', value: '1.0' },
    { propertyName: 'oneroster.version', value: '1.2' },
    ...FILES.map((f) => ({ propertyName: `file.${f}`, value: HEAD[f] ? 'bulk' : 'absent' })),
    { propertyName: 'source.systemName', value: 'MySl8te' },
    { propertyName: 'source.systemCode', value: String(tenantId) },
  ];
  const files = { 'manifest.csv': csv(['propertyName', 'value'], manifest) };
  for (const [k, header] of Object.entries(HEAD)) files[`${k}.csv`] = csv(header, out[k]);

  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.oneroster', entityId: tenantId, action: 'sis.oneroster.exported', after: { academicYear: year, guardians: Boolean(guardians), contact: Boolean(contact), users: out.users.length, classes: out.classes.length }, severity: 'warning', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return { year, files, counts: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])) };
}

async function exportZip(ctx, opts) {
  const { year, files } = await buildRoster(ctx, opts);
  const zip = new JSZip();
  for (const [name, text] of Object.entries(files)) zip.file(name, text);
  return { year, buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) };
}

module.exports = { buildRoster, exportZip, gradeCode, sessionOf };
