/**
 * Student welfare: discipline incidents and merits, counselling notes (restricted to the
 * school's named counsellors), sick-room visits, and early-warning flags built from
 * attendance, marks, LMS work and conduct.
 *
 * Who sees what:
 * - Incidents: any teacher reports; a teacher sees what they reported and incidents about
 *   students in classes they teach. Every report goes straight to the parents, who acknowledge
 *   it, which closes it. The Office and the school admin get serious concerns only (and what
 *   they reported themselves): those also need an action from them. Only the admin can suspend.
 *   If a parent never answers, the admin can close a serious concern by giving a reason.
 *   A minor or major concern with no parent login to wait for is closed by whoever reported it.
 * - Counselling notes: only counsellors named by the school admin read the text. The admin
 *   sees that notes exist and reads the text only when shared or marked safeguarding.
 *   Every read of note text is audited.
 * - Health visits: the Office and named nurses record and read; parents see their child's.
 */
const { compareClasses } = require('../../utils/classOrder');
const mongoose = require('mongoose');
const Incident = require('../../models/sis/incident.model');
const CounsellingNote = require('../../models/sis/counsellingNote.model');
const HealthVisit = require('../../models/sis/healthVisit.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const DailyAttendance = require('../../models/sis/dailyAttendance.model');
const ExamMark = require('../../models/sis/examMark.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const SchoolProfile = require('../../models/sis/schoolProfile.model');
const User = require('../../models/user.model');
const LoginActivity = require('../../models/loginActivity.model');
const FileAsset = require('../../models/fileAsset.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');

const DAY = 24 * 60 * 60 * 1000;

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
const role = (ctx) => permissionRole(ctx.user);
const isAdmin = (ctx) => role(ctx) === 'admin';
const isOffice = (ctx) => ['admin', 'registrar'].includes(role(ctx));
const isStaff = (ctx) => ['admin', 'registrar', 'teacher'].includes(role(ctx));
const name = (s) => [s?.firstName, s?.lastName].filter(Boolean).join(' ');
const ids = (list) => list.map((x) => String(x));

function audit(ctx, tenantId, entityType, entityId, action, after = {}, severity = 'info') {
  return recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, after, severity, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
}

function parseDate(v, label) {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw httpError(400, `Invalid ${label}`);
  return d;
}

async function staffSettings(tenantId) {
  const p = await SchoolProfile.findOne({ rootAccountId: tenantId }).select('counsellorIds nurseIds librarianIds wardenIds').lean();
  return { counsellorIds: ids(p?.counsellorIds || []), nurseIds: ids(p?.nurseIds || []), librarianIds: ids(p?.librarianIds || []), wardenIds: ids(p?.wardenIds || []) };
}

/** Classes this teacher teaches or is class teacher of, and the students in them. */
async function myClassStudents(ctx, tenantId) {
  const me = oid(ctx.actorId, 'user');
  const taught = await ClassSubject.find({ rootAccountId: tenantId, teacherId: me }).distinct('classGroupId');
  const classes = await ClassGroup.find({ rootAccountId: tenantId, active: { $ne: false }, $or: [{ _id: { $in: taught } }, { classTeacherId: me }] }).lean();
  if (!classes.length) return { classes, studentIds: [] };
  const students = await StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled', $or: classes.map((c) => ({ classLevel: c.classLevel, section: c.section })) }).select('_id').lean();
  return { classes, studentIds: students.map((s) => s._id) };
}

async function studentsIn(tenantId, studentIds) {
  const list = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: studentIds } }).select('firstName lastName admissionNumber classLevel section status').lean();
  return new Map(list.map((s) => [String(s._id), s]));
}

async function notifyGuardians(tenantId, studentIds, { title, message, link }) {
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: studentIds }, receivesCommunication: { $ne: false } }).lean();
  if (!links.length) return 0;
  const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) }, userId: { $ne: null } }).select('userId').lean();
  let sent = 0;
  try {
    const { createNotification } = require('../notification/notificationCreate.service');
    for (const g of guardians) {
      await createNotification(g.userId, { type: 'system', title, message, link });
      sent += 1;
    }
  } catch (err) {
    console.warn('Welfare notification not sent:', err.message);
  }
  return sent;
}

async function notifyUsers(userIds, { title, message, link }) {
  try {
    const { createNotification } = require('../notification/notificationCreate.service');
    for (const u of userIds) await createNotification(u, { type: 'system', title, message, link });
  } catch (err) {
    console.warn('Welfare notification not sent:', err.message);
  }
}

// ——— Student search for staff (minimal fields) ———

async function findStudents(ctx, { q } = {}) {
  if (!isStaff(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const text = String(q || '').trim();
  if (text.length < 2) return [];
  const rx = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const or = [{ firstName: rx }, { lastName: rx }, { admissionNumber: rx }];
  const classMatch = text.match(/^([A-Za-z0-9]+)\s*[-/]\s*([A-Za-z0-9]+)$/);
  if (classMatch) {
    const level = classMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const section = classMatch[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    or.push({ classLevel: new RegExp(`^${level}$`, 'i'), section: new RegExp(`^${section}$`, 'i') });
  }
  const filter = { rootAccountId: tenantId, status: 'enrolled', $or: or };
  if (!isOffice(ctx)) {
    const mine = await myClassStudents(ctx, tenantId);
    if (!mine.studentIds.length) return [];
    filter._id = { $in: mine.studentIds };
  }
  return StudentRecord.find(filter)
    .select('firstName lastName admissionNumber classLevel section')
    .sort({ firstName: 1 })
    .limit(20)
    .lean();
}

const classLabelOf = (c) => (c.section ? `${c.classLevel}-${c.section}` : String(c.classLevel || ''));

/** Classes staff can pick from: Office sees all active; teachers see classes they teach. */
async function listPickerClasses(ctx) {
  if (!isStaff(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  let classes;
  if (isOffice(ctx)) {
    classes = await ClassGroup.find({ rootAccountId: tenantId, active: { $ne: false } }).lean();
  } else {
    classes = (await myClassStudents(ctx, tenantId)).classes;
  }
  return classes
    .map((c) => ({ _id: c._id, label: classLabelOf(c), classLevel: c.classLevel, section: c.section, academicYear: c.academicYear }))
    .sort((a, b) => compareClasses(a.label, b.label));
}

/** Enrolled students in a class. Teachers may only open classes they teach. */
async function listClassStudents(ctx, classGroupId) {
  if (!isStaff(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const id = oid(classGroupId, 'class');
  const cls = await ClassGroup.findOne({ _id: id, rootAccountId: tenantId, active: { $ne: false } }).lean();
  if (!cls) throw httpError(404, 'Class not found');
  if (!isOffice(ctx)) {
    const mine = (await myClassStudents(ctx, tenantId)).classes.map((c) => String(c._id));
    if (!mine.includes(String(cls._id))) throw httpError(403, 'Not your class', 'NOT_YOUR_CLASS');
  }
  const students = await StudentRecord.find({
    rootAccountId: tenantId,
    status: 'enrolled',
    classLevel: cls.classLevel,
    section: cls.section,
  })
    .select('firstName lastName admissionNumber classLevel section rollNumber')
    .lean();
  students.sort(
    (a, b) =>
      String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true }) ||
      String(a.firstName || '').localeCompare(String(b.firstName || ''))
  );
  return students.map((s) => ({
    _id: s._id,
    firstName: s.firstName,
    lastName: s.lastName,
    admissionNumber: s.admissionNumber,
    classLevel: s.classLevel,
    section: s.section,
    rollNumber: s.rollNumber,
  }));
}

// ——— Staff settings: counsellors and nurses ———

/** What this person can open, so the screens show only their tabs. */
async function myAccess(ctx) {
  if (!isStaff(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const { counsellorIds, nurseIds, librarianIds, wardenIds } = await staffSettings(tenantId);
  const me = String(ctx.actorId);
  return {
    office: isOffice(ctx),
    admin: isAdmin(ctx),
    counsellor: counsellorIds.includes(me),
    nurse: isOffice(ctx) || nurseIds.includes(me),
    librarian: isOffice(ctx) || librarianIds.includes(me),
    warden: isOffice(ctx) || wardenIds.includes(me),
  };
}

async function welfareStaff(ctx) {
  if (!isOffice(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const s = await staffSettings(tenantId);
  const staff = await User.find({ rootAccountId: tenantId, role: { $in: ['teacher', 'registrar', 'admin'] } })
    .select('firstName lastName email role')
    .setOptions({ skipTenantScope: true })
    .sort({ firstName: 1 })
    .limit(500)
    .lean();
  return { ...s, staff: staff.map((u) => ({ _id: u._id, name: name(u), email: u.email, role: u.role })) };
}

async function saveWelfareStaff(ctx, { counsellorIds, nurseIds, librarianIds, wardenIds } = {}) {
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can give staff these duties', 'ADMIN_ONLY');
  const tenantId = tenantOf(ctx);
  const clean = async (list, label) => {
    if (list === undefined) return undefined;
    if (!Array.isArray(list) || list.length > 50) throw httpError(400, `Invalid ${label}`);
    const want = list.map((x) => oid(x, label));
    const found = await User.find({ _id: { $in: want }, rootAccountId: tenantId, role: { $in: ['teacher', 'registrar', 'admin'] } }).select('_id').setOptions({ skipTenantScope: true }).lean();
    if (found.length !== new Set(ids(want)).size) throw httpError(400, `Every ${label.slice(0, -1)} must be a staff login at this school`, 'NOT_STAFF');
    return found.map((u) => u._id);
  };
  const set = {};
  const c = await clean(counsellorIds, 'counsellors');
  const n = await clean(nurseIds, 'nurses');
  const l = await clean(librarianIds, 'librarians');
  const w = await clean(wardenIds, 'wardens');
  if (c) set.counsellorIds = c;
  if (n) set.nurseIds = n;
  if (l) set.librarianIds = l;
  if (w) set.wardenIds = w;
  await SchoolProfile.findOneAndUpdate({ rootAccountId: tenantId }, { $set: set, $setOnInsert: { rootAccountId: tenantId, accountId: tenantId } }, { upsert: true, runValidators: true });
  await audit(ctx, tenantId, 'sis.welfare', tenantId, 'sis.welfare.staff_changed', { counsellors: ids(set.counsellorIds || []), nurses: ids(set.nurseIds || []), librarians: ids(set.librarianIds || []), wardens: ids(set.wardenIds || []) }, 'warning');
  return welfareStaff(ctx);
}

// ——— Incidents ———

const INCIDENT_EDIT = ['category', 'severity', 'place', 'description', 'date'];
const INCIDENT_DECIDE = ['action', 'actionNote', 'suspensionDays', 'status', 'shareWithParent'];

async function incidentScope(ctx, tenantId) {
  if (isOffice(ctx)) return { $or: [{ kind: 'concern', severity: 'serious' }, { reportedBy: oid(ctx.actorId) }] };
  if (role(ctx) !== 'teacher') throw httpError(403, 'Not allowed');
  const { studentIds } = await myClassStudents(ctx, tenantId);
  return { $or: [{ reportedBy: oid(ctx.actorId) }, { studentIds: { $in: studentIds } }] };
}

/** Students with a parent who has finished setting up a login and gets school messages. */
async function studentsWithParentLogin(tenantId, studentIds) {
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: studentIds }, receivesCommunication: { $ne: false }, canViewRecords: { $ne: false } })
    .select('studentId guardianId')
    .lean();
  const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) }, userId: { $ne: null } }).select('userId').lean();
  const ready = await User.find({ _id: { $in: guardians.map((g) => g.userId) }, pendingPasswordSetup: { $ne: true } })
    .select('_id')
    .setOptions({ skipTenantScope: true })
    .lean();
  const readyUsers = new Set(ids(ready.map((x) => x._id)));
  const readyGuardians = new Set(ids(guardians.filter((g) => readyUsers.has(String(g.userId))).map((g) => g._id)));
  return new Set(ids(links.filter((l) => readyGuardians.has(String(l.guardianId))).map((l) => l.studentId)));
}

/** Per student: has a parent acknowledged, are we waiting for one, or is there no login to wait for? */
function parentStates(incident, withLogin) {
  if (!incident.shareWithParent) return [];
  return incident.studentIds.map((id) => {
    const ack = (incident.acknowledgements || []).find((a) => String(a.studentId) === String(id));
    if (ack) return { studentId: id, state: 'acknowledged', at: ack.at };
    return { studentId: id, state: withLogin.has(String(id)) ? 'waiting' : 'no_account', at: null };
  });
}

/** Close an incident once every student's parent has acknowledged it and nothing is left for the Office. */
async function closeIfSettled(tenantId, incidentId, resolvedBy = null) {
  const inc = await Incident.findOne({ rootAccountId: tenantId, _id: incidentId }).lean();
  if (!inc || inc.status !== 'open' || !inc.shareWithParent) return;
  const acknowledged = new Set((inc.acknowledgements || []).map((a) => String(a.studentId)));
  if (!inc.studentIds.every((id) => acknowledged.has(String(id)))) return;
  if (inc.kind === 'concern' && inc.severity === 'serious' && inc.action === 'none') return;
  await Incident.updateOne({ rootAccountId: tenantId, _id: inc._id, status: 'open' }, { $set: { status: 'resolved', resolvedBy, resolvedAt: new Date() } });
}

/** What the person who made the report may still do with it, without asking the Office. */
function reporterCan(ctx, incident, withLogin) {
  const mine = String(incident.reportedBy) === String(ctx.actorId);
  const waiting = parentStates(incident, withLogin).some((p) => p.state === 'waiting');
  return {
    canShare: mine && !incident.shareWithParent,
    canClose: mine && incident.shareWithParent && incident.status === 'open' && incident.kind === 'concern' && !isSerious(incident) && !waiting,
  };
}

const isSerious = (i) => i.kind === 'concern' && i.severity === 'serious';

async function withNames(ctx, tenantId, incidents) {
  const withLogin = await studentsWithParentLogin(tenantId, incidents.flatMap((i) => i.studentIds));
  const sMap = await studentsIn(tenantId, incidents.flatMap((i) => i.studentIds));
  const users = await User.find({ _id: { $in: incidents.flatMap((i) => [i.reportedBy, i.resolvedBy].filter(Boolean)) } })
    .select('firstName lastName')
    .setOptions({ skipTenantScope: true })
    .lean();
  const uMap = new Map(users.map((u) => [String(u._id), name(u)]));
  return incidents.map(({ acknowledgements, ...i }) => ({
    ...i,
    parents: parentStates({ ...i, acknowledgements }, withLogin),
    ...reporterCan(ctx, { ...i, acknowledgements }, withLogin),
    students: i.studentIds.map((id) => sMap.get(String(id))).filter(Boolean),
    reportedByName: uMap.get(String(i.reportedBy)) || '',
    resolvedByName: i.resolvedBy ? uMap.get(String(i.resolvedBy)) || '' : '',
  }));
}

async function listIncidents(ctx, { studentId, status, kind, from, to, limit } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId, ...(await incidentScope(ctx, tenantId)) };
  if (studentId) filter.studentIds = oid(studentId, 'student');
  if (status) filter.status = String(status);
  if (kind) filter.kind = String(kind);
  const f = parseDate(from, 'from date');
  const t = parseDate(to, 'to date');
  if (f || t) filter.date = { ...(f ? { $gte: f } : {}), ...(t ? { $lte: new Date(t.getTime() + DAY - 1) } : {}) };
  const rows = await Incident.find(filter).sort({ date: -1, _id: -1 }).limit(Math.min(Number(limit) || 200, 500)).lean();
  return withNames(ctx, tenantId, rows);
}

const ATTACHMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const ATTACHMENT_MAX_COUNT = 5;
const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

function checkAttachments(files) {
  if (files.length > ATTACHMENT_MAX_COUNT) throw httpError(400, `Attach at most ${ATTACHMENT_MAX_COUNT} files`);
  for (const f of files) {
    if (!ATTACHMENT_TYPES.includes(String(f.mimetype || '').toLowerCase())) throw httpError(400, 'Attach photos (JPG or PNG), PDF or Word files');
    if ((f.size || f.buffer?.length || 0) > ATTACHMENT_MAX_BYTES) throw httpError(400, 'Each file can be at most 10 MB');
  }
}

/** Private to the uploader in the general file store; everyone else goes through incidentFile below. */
async function storeAttachments(ctx, files) {
  const { createFileAsset } = require('../fileAsset.service');
  const stored = [];
  try {
    for (const file of files) {
      stored.push(await createFileAsset({ file, uploadedBy: ctx.user, category: 'system', visibility: 'private', accessScope: { ownerOnly: true }, skipLifecycleCheck: true, metadata: { ip: ctx.ip, requestId: ctx.requestId, purpose: 'sis.incident' } }));
    }
  } catch (err) {
    await removeAttachments(ctx, stored);
    throw err;
  }
  return stored;
}

async function removeAttachments(ctx, assets) {
  const { deleteFileAsset } = require('../fileAsset.service');
  for (const a of assets) await deleteFileAsset(String(a._id), ctx.user, { ip: ctx.ip, requestId: ctx.requestId }).catch((err) => console.error('Welfare file clean-up failed:', err.message));
}

async function attachmentAsset(ctx, tenantId, incident, fileId) {
  const wanted = String(oid(fileId, 'file'));
  if (!incident || !(incident.attachments || []).some((a) => String(a.fileAssetId) === wanted)) throw httpError(404, 'File not found');
  const asset = await FileAsset.findOne({ _id: wanted, rootAccountId: tenantId, isDeleted: { $ne: true } }).lean();
  if (!asset) throw httpError(404, 'File not found');
  await audit(ctx, tenantId, 'sis.incident', incident._id, 'sis.incidents.file_viewed', { fileAssetId: wanted });
  return asset;
}

/** A file on a report, for staff who may see that report. */
async function incidentFile(ctx, id, fileId) {
  const tenantId = tenantOf(ctx);
  const inc = await Incident.findOne({ rootAccountId: tenantId, _id: oid(id, 'incident'), ...(await incidentScope(ctx, tenantId)) }).lean();
  return attachmentAsset(ctx, tenantId, inc, fileId);
}

/** A file on a report about the parent's own child. */
async function parentIncidentFile(ctx, studentId, incidentId, fileId) {
  const { myChild } = require('./parentApp.service');
  const { tenantId, student } = await myChild(ctx, studentId);
  const inc = await Incident.findOne({ rootAccountId: tenantId, _id: oid(incidentId, 'incident'), studentIds: student._id, shareWithParent: true }).lean();
  return attachmentAsset(ctx, tenantId, inc, fileId);
}

async function createIncident(ctx, body = {}, files = []) {
  if (!isStaff(ctx)) throw httpError(403, 'Not allowed');
  const tenantId = tenantOf(ctx);
  const studentIds = [...new Set((Array.isArray(body.studentIds) ? body.studentIds : []).map(String))].map((x) => oid(x, 'student'));
  if (!studentIds.length) throw httpError(400, 'Choose at least one student');
  checkAttachments(files);
  const found = await StudentRecord.countDocuments({ rootAccountId: tenantId, _id: { $in: studentIds } });
  if (found !== studentIds.length) throw httpError(404, 'Student not found');
  const doc = { rootAccountId: tenantId, accountId: tenantId, kind: body.kind === 'merit' ? 'merit' : 'concern', studentIds, reportedBy: ctx.actorId, date: parseDate(body.date, 'date') || new Date() };
  for (const k of INCIDENT_EDIT) if (body[k] !== undefined && k !== 'date') doc[k] = body[k];
  if (isOffice(ctx)) for (const k of INCIDENT_DECIDE) if (body[k] !== undefined) doc[k] = body[k];
  doc.shareWithParent = true;
  if (doc.kind === 'merit') {
    doc.severity = 'minor';
    doc.action = 'none';
  }
  if ((doc.action === 'suspension' || doc.suspensionDays > 0) && !isAdmin(ctx)) throw httpError(403, 'Only the school admin can suspend a student', 'ADMIN_ONLY');
  if (doc.status === 'resolved' && doc.kind === 'concern' && doc.severity === 'serious') throw httpError(409, 'A serious concern cannot be reported as already closed', 'SERIOUS_OPEN');
  if (doc.status === 'resolved') Object.assign(doc, { resolvedBy: ctx.actorId, resolvedAt: new Date() });
  if (doc.date.getTime() > Date.now() + DAY) throw httpError(400, 'The date cannot be in the future');
  // Checked before any file is stored, so a rejected report leaves nothing behind.
  await new Incident(doc).validate();
  const assets = await storeAttachments(ctx, files);
  doc.attachments = assets.map((a) => ({ fileAssetId: a._id, name: a.originalName.slice(0, 255), size: a.size, mimeType: a.mimeType }));
  const created = await Incident.create(doc).catch(async (err) => {
    await removeAttachments(ctx, assets);
    throw err;
  });
  await audit(ctx, tenantId, 'sis.incident', created._id, `sis.incidents.${created.kind}_reported`, { students: ids(studentIds), category: created.category, severity: created.severity, files: assets.length }, created.severity === 'serious' ? 'warning' : 'info');
  await shareIncident(tenantId, created);
  if (created.kind === 'concern' && created.severity === 'serious') {
    const admins = await User.find({ rootAccountId: tenantId, role: 'admin' }).select('_id').setOptions({ skipTenantScope: true }).lean();
    await notifyUsers(admins.map((a) => a._id).filter((a) => String(a) !== String(ctx.actorId)), { title: 'Serious incident reported', message: `A serious ${created.category.replace(/_/g, ' ')} incident needs your attention.`, link: '/registrar/welfare' });
  }
  return (await withNames(ctx, tenantId, [created.toObject()]))[0];
}

async function shareIncident(tenantId, incident) {
  if (incident.parentNotifiedAt) return;
  const merit = incident.kind === 'merit';
  await notifyGuardians(tenantId, incident.studentIds, {
    title: merit ? 'Well done!' : 'A note from school',
    message: merit ? `Your child was recognised for ${incident.category.replace(/_/g, ' ')}. Please open the app to read and acknowledge it.` : 'The school has shared a conduct note about your child. Please open the app to read and acknowledge it.',
    link: '/parent',
  });
  await Incident.updateOne({ _id: incident._id, rootAccountId: tenantId }, { $set: { parentNotifiedAt: new Date() } });
}

async function updateIncident(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const inc = await Incident.findOne({ rootAccountId: tenantId, _id: oid(id, 'incident'), ...(await incidentScope(ctx, tenantId)) });
  if (!inc) throw httpError(404, 'Incident not found');
  const before = inc.toObject();
  const mine = String(inc.reportedBy) === String(ctx.actorId);
  if (body.shareWithParent === false) throw httpError(400, 'Reports always go to parents', 'ALWAYS_SHARED');
  const decides = INCIDENT_DECIDE.filter((k) => body[k] !== undefined);
  const sends = decides.length === 1 && decides[0] === 'shareWithParent';
  const closes = body.status === 'resolved' && before.status !== 'resolved';
  const reporterCloses = closes && decides.length === 1 && !isSerious(before);
  if (decides.length && !isOffice(ctx) && !(mine && (sends || reporterCloses))) throw httpError(403, 'Only the Office or the school admin decides the action', 'OFFICE_ONLY');
  const edits = INCIDENT_EDIT.some((k) => body[k] !== undefined);
  if (edits && !(isOffice(ctx) || (mine && inc.status === 'open'))) throw httpError(403, 'Only the reporter can edit an open incident', 'NOT_YOURS');
  for (const k of INCIDENT_EDIT) if (body[k] !== undefined) inc[k] = k === 'date' ? parseDate(body[k], 'date') : body[k];
  if (body.date !== undefined && inc.date && inc.date.getTime() > Date.now() + DAY) throw httpError(400, 'The date cannot be in the future');
  for (const k of INCIDENT_DECIDE) if (body[k] !== undefined) inc[k] = body[k];
  if ((inc.action === 'suspension' || inc.suspensionDays > 0) && (before.action !== inc.action || before.suspensionDays !== inc.suspensionDays) && !isAdmin(ctx)) {
    throw httpError(403, 'Only the school admin can suspend a student', 'ADMIN_ONLY');
  }
  if (closes) {
    if (isSerious(inc) && inc.action === 'none') throw httpError(409, 'Choose an action before closing a serious concern', 'ACTION_REQUIRED');
    const waiting = parentStates(before, await studentsWithParentLogin(tenantId, before.studentIds)).some((p) => p.state === 'waiting');
    const reason = typeof body.closeReason === 'string' ? body.closeReason.trim() : '';
    if (waiting && !(isAdmin(ctx) && isSerious(before) && isSerious(inc) && reason)) throw httpError(409, 'A parent still has to acknowledge this report', 'PARENT_PENDING');
    if (waiting) inc.closeReason = reason;
    if (!isSerious(inc) && !before.shareWithParent) throw httpError(409, 'Send this report to the parents first', 'NOT_SHARED');
  }
  if (inc.status === 'resolved' && before.status !== 'resolved') Object.assign(inc, { resolvedBy: ctx.actorId, resolvedAt: new Date() });
  if (inc.status === 'open' && before.status === 'resolved') Object.assign(inc, { resolvedBy: null, resolvedAt: null, closeReason: '' });
  await inc.save();
  await audit(ctx, tenantId, 'sis.incident', inc._id, 'sis.incidents.updated', { from: { status: before.status, action: before.action, shared: before.shareWithParent }, to: { status: inc.status, action: inc.action, shared: inc.shareWithParent }, ...(closes && inc.closeReason ? { closedWithoutParent: inc.closeReason } : {}) });
  if (inc.shareWithParent && !before.shareWithParent) await shareIncident(tenantId, inc);
  // An action was the last thing a serious concern was waiting for. Not when someone is reopening it.
  if (body.action !== undefined && body.status !== 'open') await closeIfSettled(tenantId, inc._id, ctx.actorId);
  return (await withNames(ctx, tenantId, [await Incident.findOne({ rootAccountId: tenantId, _id: inc._id }).lean()]))[0];
}

/** Counts for one student: merits and concerns this year, open items. */
async function conductSummary(ctx, studentId) {
  const tenantId = tenantOf(ctx);
  const sid = oid(studentId, 'student');
  const scope = await incidentScope(ctx, tenantId);
  const rows = await Incident.find({ rootAccountId: tenantId, studentIds: sid, ...scope }).sort({ date: -1 }).limit(200).lean();
  return {
    merits: rows.filter((r) => r.kind === 'merit').length,
    concerns: rows.filter((r) => r.kind === 'concern').length,
    open: rows.filter((r) => r.status === 'open').length,
    serious: rows.filter((r) => r.kind === 'concern' && r.severity === 'serious').length,
    incidents: await withNames(ctx, tenantId, rows),
  };
}

// ——— Counselling notes ———

async function counsellingAccess(ctx, tenantId) {
  const { counsellorIds } = await staffSettings(tenantId);
  if (counsellorIds.includes(String(ctx.actorId))) return 'counsellor';
  if (isAdmin(ctx)) return 'admin';
  throw httpError(403, 'Only the school counsellors can open counselling notes', 'NOT_COUNSELLOR');
}

function noteView(n, access, counsellorName) {
  const readable = access === 'counsellor' || n.shareWithAdmin || n.safeguarding;
  return {
    _id: n._id,
    studentId: n.studentId,
    counsellorId: n.counsellorId,
    counsellorName,
    date: n.date,
    kind: n.kind,
    concern: n.concern,
    safeguarding: n.safeguarding,
    shareWithAdmin: n.shareWithAdmin,
    nextDate: n.nextDate,
    readable,
    notes: readable ? n.notes : null,
    plan: readable ? n.plan : null,
    referredTo: readable ? n.referredTo : null,
  };
}

async function listNotes(ctx, studentId) {
  const tenantId = tenantOf(ctx);
  const access = await counsellingAccess(ctx, tenantId);
  const sid = oid(studentId, 'student');
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).select('firstName lastName admissionNumber classLevel section').lean();
  if (!student) throw httpError(404, 'Student not found');
  const notes = await CounsellingNote.find({ rootAccountId: tenantId, studentId: sid }).sort({ date: -1 }).limit(300).lean();
  const users = await User.find({ _id: { $in: notes.map((n) => n.counsellorId) } }).select('firstName lastName').setOptions({ skipTenantScope: true }).lean();
  const uMap = new Map(users.map((u) => [String(u._id), name(u)]));
  const out = notes.map((n) => noteView(n, access, uMap.get(String(n.counsellorId)) || ''));
  const read = out.filter((n) => n.readable).length;
  if (read) await audit(ctx, tenantId, 'sis.counselling', sid, 'sis.counselling.notes_read', { notes: read, as: access }, 'warning');
  return { student, access, notes: out };
}

async function createNote(ctx, studentId, body = {}) {
  const tenantId = tenantOf(ctx);
  if ((await counsellingAccess(ctx, tenantId)) !== 'counsellor') throw httpError(403, 'Only a counsellor can write counselling notes', 'NOT_COUNSELLOR');
  const sid = oid(studentId, 'student');
  if (!(await StudentRecord.exists({ rootAccountId: tenantId, _id: sid }))) throw httpError(404, 'Student not found');
  const note = await CounsellingNote.create({
    rootAccountId: tenantId,
    accountId: tenantId,
    studentId: sid,
    counsellorId: ctx.actorId,
    date: parseDate(body.date, 'date') || new Date(),
    kind: body.kind,
    concern: body.concern,
    notes: body.notes,
    plan: body.plan,
    nextDate: parseDate(body.nextDate, 'next date'),
    safeguarding: Boolean(body.safeguarding),
    shareWithAdmin: Boolean(body.shareWithAdmin),
    referredTo: body.referredTo,
  });
  await audit(ctx, tenantId, 'sis.counselling', note._id, 'sis.counselling.note_written', { studentId: sid, safeguarding: note.safeguarding }, note.safeguarding ? 'critical' : 'info');
  if (note.safeguarding) {
    const admins = await User.find({ rootAccountId: tenantId, role: 'admin' }).select('_id').setOptions({ skipTenantScope: true }).lean();
    await notifyUsers(admins.map((a) => a._id), { title: 'Safeguarding concern', message: 'A counsellor has recorded a safeguarding concern. Please open the student’s counselling notes.', link: `/registrar/welfare?student=${sid}` });
  }
  return noteView(note.toObject(), 'counsellor', name(ctx.user));
}

async function updateNote(ctx, noteId, body = {}) {
  const tenantId = tenantOf(ctx);
  if ((await counsellingAccess(ctx, tenantId)) !== 'counsellor') throw httpError(403, 'Only a counsellor can change counselling notes', 'NOT_COUNSELLOR');
  const note = await CounsellingNote.findOne({ rootAccountId: tenantId, _id: oid(noteId, 'note') });
  if (!note) throw httpError(404, 'Note not found');
  if (String(note.counsellorId) !== String(ctx.actorId)) throw httpError(403, 'Only the counsellor who wrote this note can change it', 'NOT_YOURS');
  const wasSafeguarding = note.safeguarding;
  for (const k of ['kind', 'concern', 'notes', 'plan', 'referredTo']) if (body[k] !== undefined) note[k] = body[k];
  if (body.nextDate !== undefined) note.nextDate = parseDate(body.nextDate, 'next date');
  if (body.shareWithAdmin !== undefined) note.shareWithAdmin = Boolean(body.shareWithAdmin);
  // A safeguarding flag can be raised but not quietly taken off.
  if (body.safeguarding) note.safeguarding = true;
  await note.save();
  await audit(ctx, tenantId, 'sis.counselling', note._id, 'sis.counselling.note_changed', { safeguarding: note.safeguarding, shared: note.shareWithAdmin }, note.safeguarding && !wasSafeguarding ? 'critical' : 'info');
  return noteView(note.toObject(), 'counsellor', name(ctx.user));
}

/** A counsellor's own list: follow-ups due and students seen recently. */
async function caseload(ctx) {
  const tenantId = tenantOf(ctx);
  const access = await counsellingAccess(ctx, tenantId);
  const filter = { rootAccountId: tenantId, ...(access === 'counsellor' ? { counsellorId: oid(ctx.actorId) } : {}) };
  const recent = await CounsellingNote.find({ ...filter, date: { $gte: new Date(Date.now() - 90 * DAY) } }).sort({ date: -1 }).limit(300).lean();
  const due = await CounsellingNote.find({ ...filter, nextDate: { $ne: null, $lte: new Date(Date.now() + 7 * DAY) } }).sort({ nextDate: 1 }).limit(100).lean();
  const sMap = await studentsIn(tenantId, [...recent, ...due].map((n) => n.studentId));
  const byStudent = new Map();
  for (const n of recent) {
    const k = String(n.studentId);
    if (!byStudent.has(k)) byStudent.set(k, { student: sMap.get(k), lastSeen: n.date, sessions: 0, safeguarding: false });
    const row = byStudent.get(k);
    row.sessions += 1;
    row.safeguarding = row.safeguarding || n.safeguarding;
  }
  // Keep only the latest follow-up per student.
  const seenDue = new Set();
  const followUps = [];
  for (const n of due) {
    const k = String(n.studentId);
    if (seenDue.has(k)) continue;
    seenDue.add(k);
    followUps.push({ student: sMap.get(k), nextDate: n.nextDate, concern: n.concern });
  }
  return { access, followUps, students: [...byStudent.values()].filter((r) => r.student) };
}

// ——— Health visits ———

async function healthAccess(ctx, tenantId) {
  if (isOffice(ctx)) return true;
  const { nurseIds } = await staffSettings(tenantId);
  if (nurseIds.includes(String(ctx.actorId))) return true;
  throw httpError(403, 'Only the Office or the school nurse can open health visits', 'NOT_NURSE');
}

async function listVisits(ctx, { studentId, from, to } = {}) {
  const tenantId = tenantOf(ctx);
  await healthAccess(ctx, tenantId);
  const filter = { rootAccountId: tenantId };
  if (studentId) filter.studentId = oid(studentId, 'student');
  const f = parseDate(from, 'from date');
  const t = parseDate(to, 'to date');
  if (f || t) filter.at = { ...(f ? { $gte: f } : {}), ...(t ? { $lte: new Date(t.getTime() + DAY - 1) } : {}) };
  if (!studentId && !f) filter.at = { $gte: new Date(Date.now() - 30 * DAY) };
  const rows = await HealthVisit.find(filter).sort({ at: -1 }).limit(500).lean();
  const sMap = await studentsIn(tenantId, rows.map((r) => r.studentId));
  return rows.map((r) => ({ ...r, student: sMap.get(String(r.studentId)) || null }));
}

/** What the nurse needs at a glance: allergies, conditions, emergency notes and parents' phones. */
async function healthCard(ctx, studentId) {
  const tenantId = tenantOf(ctx);
  await healthAccess(ctx, tenantId);
  const sid = oid(studentId, 'student');
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).select('firstName lastName admissionNumber classLevel section bloodGroup medical').lean();
  if (!s) throw httpError(404, 'Student not found');
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: sid }).lean();
  const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) } }).select('firstName lastName phone').lean();
  const relOf = new Map(links.map((l) => [String(l.guardianId), l.relationship]));
  const recent = await HealthVisit.find({ rootAccountId: tenantId, studentId: sid }).sort({ at: -1 }).limit(10).lean();
  await audit(ctx, tenantId, 'sis.health', sid, 'sis.health.card_read', {});
  return { student: s, guardians: guardians.map((g) => ({ name: name(g), relationship: relOf.get(String(g._id)) || '', phone: g.phone || '' })), recent };
}

async function recordVisit(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  await healthAccess(ctx, tenantId);
  const sid = oid(body.studentId, 'student');
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).select('firstName').lean();
  if (!s) throw httpError(404, 'Student not found');
  const temp = body.temperatureC === '' || body.temperatureC === undefined || body.temperatureC === null ? null : Number(body.temperatureC);
  const visit = await HealthVisit.create({
    rootAccountId: tenantId,
    accountId: tenantId,
    studentId: sid,
    at: parseDate(body.at, 'time') || new Date(),
    complaint: body.complaint,
    temperatureC: temp,
    treatment: body.treatment,
    medicineGiven: body.medicineGiven,
    outcome: body.outcome,
    minutes: Number(body.minutes) || 0,
    parentInformed: Boolean(body.parentInformed),
    recordedBy: ctx.actorId,
  });
  await audit(ctx, tenantId, 'sis.health', visit._id, 'sis.health.visit_recorded', { studentId: sid, outcome: visit.outcome });
  if (['sent_home', 'hospital'].includes(visit.outcome) || body.notifyParent) {
    const sent = await notifyGuardians(tenantId, [sid], {
      title: visit.outcome === 'hospital' ? `${s.firstName} was taken to hospital` : visit.outcome === 'sent_home' ? `${s.firstName} is being sent home` : `${s.firstName} visited the sick room`,
      message: `Reason: ${visit.complaint}. Please call the school office if you have questions.`,
      link: '/parent',
    });
    if (sent) {
      visit.parentNotifiedAt = new Date();
      await visit.save();
    }
  }
  return visit.toObject();
}

// ——— Parent views ———

async function parentConduct(ctx, studentId) {
  const { myChild } = require('./parentApp.service');
  const { tenantId, student } = await myChild(ctx, studentId);
  const incidents = await Incident.find({ rootAccountId: tenantId, studentIds: student._id, shareWithParent: true }).sort({ date: -1 }).limit(100).lean();
  const visits = await HealthVisit.find({ rootAccountId: tenantId, studentId: student._id }).sort({ at: -1 }).limit(50).lean();
  return {
    incidents: incidents.map((i) => ({ _id: i._id, acknowledgedAt: (i.acknowledgements || []).find((a) => String(a.studentId) === String(student._id))?.at || null, kind: i.kind, date: i.date, category: i.category, severity: i.severity, description: i.description, attachments: i.attachments || [], action: i.action, actionNote: i.actionNote, suspensionDays: i.suspensionDays, status: i.status })),
    visits: visits.map((v) => ({ _id: v._id, at: v.at, complaint: v.complaint, treatment: v.treatment, medicineGiven: v.medicineGiven, outcome: v.outcome, temperatureC: v.temperatureC })),
  };
}

/** A parent confirms they have read a report about their child. The first parent's answer counts. */
async function parentAcknowledge(ctx, studentId, incidentId) {
  const { myChild } = require('./parentApp.service');
  const { tenantId, student, guardian } = await myChild(ctx, studentId);
  const mine = { rootAccountId: tenantId, _id: oid(incidentId, 'incident'), studentIds: student._id, shareWithParent: true };
  if (!(await Incident.exists(mine))) throw httpError(404, 'Report not found');
  const at = new Date();
  const saved = await Incident.updateOne({ ...mine, 'acknowledgements.studentId': { $ne: student._id } }, { $push: { acknowledgements: { studentId: student._id, guardianId: guardian._id, at } } });
  if (saved.modifiedCount) await audit(ctx, tenantId, 'sis.incident', mine._id, 'sis.incidents.parent_acknowledged', { studentId: String(student._id), guardianId: String(guardian._id) });
  await closeIfSettled(tenantId, mine._id);
  const inc = await Incident.findOne(mine).lean();
  return { _id: inc._id, status: inc.status, acknowledgedAt: inc.acknowledgements.find((a) => String(a.studentId) === String(student._id))?.at || at };
}

// ——— Early warning ———

const THRESHOLDS = { attendanceWatch: 85, attendanceHigh: 75, absentStreak: 3, passPercent: 33, missedWork: 3, noLoginDays: 14, concerns: 3 };

async function attendanceStats(tenantId, classGroupIds, since) {
  const regs = await DailyAttendance.find({ rootAccountId: tenantId, classGroupId: { $in: classGroupIds }, period: -1, date: { $gte: since } }).sort({ date: 1 }).select('date entries').lean();
  const stats = new Map();
  for (const r of regs) {
    for (const e of r.entries) {
      const k = String(e.studentId);
      if (!stats.has(k)) stats.set(k, { days: 0, present: 0, streak: 0 });
      const s = stats.get(k);
      if (e.status === 'leave' || e.status === 'excused') continue;
      s.days += 1;
      if (e.status === 'absent') s.streak += 1;
      else s.streak = 0;
      s.present += e.status === 'half_day' ? 0.5 : e.status === 'absent' ? 0 : 1;
    }
  }
  return stats;
}

async function failingSubjects(tenantId, studentIds) {
  const marks = await ExamMark.find({ rootAccountId: tenantId, studentId: { $in: studentIds }, absent: false, marks: { $nin: [{}, null] }, maxTotal: { $gt: 0 } })
    .sort({ updatedAt: -1 })
    .select('studentId subject total maxTotal')
    .limit(20000)
    .lean();
  const latest = new Map();
  for (const m of marks) {
    const k = `${m.studentId}|${m.subject}`;
    if (!latest.has(k)) latest.set(k, m);
  }
  const out = new Map();
  for (const m of latest.values()) {
    if ((m.total / m.maxTotal) * 100 < THRESHOLDS.passPercent) {
      const k = String(m.studentId);
      out.set(k, [...(out.get(k) || []), m.subject]);
    }
  }
  return out;
}

async function lmsStats(tenantId, students, since) {
  const out = new Map();
  const withLogin = students.filter((s) => s.userId);
  if (!withLogin.length) return out;
  const Course = require('../../models/course.model');
  const Module = require('../../models/module.model');
  const Assignment = require('../../models/Assignment');
  const Submission = require('../../models/Submission');
  const userIds = withLogin.map((s) => s.userId);
  const users = await User.find({ _id: { $in: userIds } }).select('lastLogin').setOptions({ skipTenantScope: true }).lean();
  const lastLogin = new Map(users.map((u) => [String(u._id), u.lastLogin || null]));
  const missingLogin = users.filter((u) => !u.lastLogin).map((u) => u._id);
  if (missingLogin.length) {
    const latest = await LoginActivity.aggregate([
      { $match: { userId: { $in: missingLogin }, success: true } },
      { $group: { _id: '$userId', last: { $max: '$timestamp' } } },
    ]);
    latest.forEach((row) => lastLogin.set(String(row._id), row.last));
  }
  const courses = await Course.find({ rootAccountId: tenantId, students: { $in: userIds } }).select('_id students').setOptions({ skipTenantScope: true }).lean();
  const modules = await Module.find({ rootAccountId: tenantId, course: { $in: courses.map((c) => c._id) } }).select('_id course').setOptions({ skipTenantScope: true }).lean();
  const courseOfModule = new Map(modules.map((m) => [String(m._id), String(m.course)]));
  const now = new Date();
  const assignments = await Assignment.find({ rootAccountId: tenantId, module: { $in: modules.map((m) => m._id) }, published: true, dueDate: { $gte: since, $lte: now } })
    .select('_id module')
    .setOptions({ skipTenantScope: true })
    .lean();
  const subs = await Submission.find({ rootAccountId: tenantId, assignment: { $in: assignments.map((a) => a._id) }, student: { $in: userIds } })
    .select('assignment student')
    .setOptions({ skipTenantScope: true })
    .lean();
  const done = new Set(subs.map((s) => `${s.assignment}|${s.student}`));
  for (const s of withLogin) {
    const u = String(s.userId);
    const myCourses = new Set(courses.filter((c) => c.students.some((x) => String(x) === u)).map((c) => String(c._id)));
    const due = assignments.filter((a) => myCourses.has(courseOfModule.get(String(a.module))));
    const missed = due.filter((a) => !done.has(`${a._id}|${u}`)).length;
    const ll = lastLogin.get(u);
    out.set(String(s._id), { due: due.length, missed, lastLogin: ll, daysSinceLogin: ll ? Math.floor((now - new Date(ll)) / DAY) : null });
  }
  return out;
}

/**
 * Students who may need help, for one class or (Office) the whole school.
 * Each flag says why, so a teacher can act on it.
 */
async function earlyWarning(ctx, { classGroupId, days } = {}) {
  const tenantId = tenantOf(ctx);
  const windowDays = Math.min(Math.max(Number(days) || 30, 7), 120);
  const since = new Date(Date.now() - windowDays * DAY);
  let classes;
  if (isOffice(ctx)) {
    classes = await ClassGroup.find({ rootAccountId: tenantId, active: { $ne: false }, ...(classGroupId ? { _id: oid(classGroupId, 'class') } : {}) }).lean();
  } else if (role(ctx) === 'teacher') {
    classes = (await myClassStudents(ctx, tenantId)).classes;
    if (classGroupId) classes = classes.filter((c) => String(c._id) === String(classGroupId));
    if (classGroupId && !classes.length) throw httpError(403, 'You do not teach this class', 'NOT_YOUR_CLASS');
  } else throw httpError(403, 'Not allowed');
  if (!classes.length) return { windowDays, thresholds: THRESHOLDS, rows: [] };
  // The latest year's class for each level+section.
  const latest = new Map();
  for (const c of classes) {
    const k = `${c.classLevel}|${c.section}`;
    if (!latest.has(k) || String(c.academicYear) > String(latest.get(k).academicYear)) latest.set(k, c);
  }
  classes = [...latest.values()];
  const classOf = new Map(classes.map((c) => [`${c.classLevel}|${c.section}`, c]));
  const students = await StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled', $or: classes.map((c) => ({ classLevel: c.classLevel, section: c.section })) })
    .select('firstName lastName admissionNumber classLevel section userId')
    .limit(5000)
    .lean();
  const sids = students.map((s) => s._id);
  const [att, fails, lms, concerns] = await Promise.all([
    attendanceStats(tenantId, classes.map((c) => c._id), since),
    failingSubjects(tenantId, sids),
    lmsStats(tenantId, students, since),
    Incident.find({ rootAccountId: tenantId, kind: 'concern', studentIds: { $in: sids }, date: { $gte: since }, ...(isOffice(ctx) ? { severity: 'serious' } : {}) }).select('studentIds severity').lean(),
  ]);
  const conduct = new Map();
  for (const i of concerns) {
    for (const s of i.studentIds) {
      const k = String(s);
      const c = conduct.get(k) || { count: 0, serious: 0 };
      c.count += 1;
      if (i.severity === 'serious') c.serious += 1;
      conduct.set(k, c);
    }
  }
  const rows = [];
  for (const s of students) {
    const k = String(s._id);
    const flags = [];
    const a = att.get(k);
    const pct = a && a.days ? Math.round((a.present / a.days) * 1000) / 10 : null;
    if (pct !== null && pct < THRESHOLDS.attendanceWatch) flags.push({ code: 'attendance', level: pct < THRESHOLDS.attendanceHigh ? 'high' : 'watch', text: `Attendance ${pct}% in the last ${windowDays} days` });
    if (a && a.streak >= THRESHOLDS.absentStreak) flags.push({ code: 'absent_streak', level: 'high', text: `Absent the last ${a.streak} school days` });
    const f = fails.get(k) || [];
    if (f.length) flags.push({ code: 'marks', level: f.length >= 2 ? 'high' : 'watch', text: `Below ${THRESHOLDS.passPercent}% in ${f.join(', ')}` });
    const l = lms.get(k);
    if (l && l.missed >= THRESHOLDS.missedWork) flags.push({ code: 'missed_work', level: l.missed >= THRESHOLDS.missedWork * 2 ? 'high' : 'watch', text: `Missed ${l.missed} of ${l.due} online assignments` });
    if (l && s.userId && (l.daysSinceLogin === null || l.daysSinceLogin >= THRESHOLDS.noLoginDays)) flags.push({ code: 'no_login', level: 'watch', text: l.daysSinceLogin === null ? 'Has never signed in to the LMS' : `Not signed in for ${l.daysSinceLogin} days` });
    const c = conduct.get(k);
    if (c && (c.count >= THRESHOLDS.concerns || c.serious)) flags.push({ code: 'conduct', level: c.serious ? 'high' : 'watch', text: isOffice(ctx) ? `${c.serious} serious conduct concern${c.serious === 1 ? '' : 's'}` : `${c.count} conduct concern${c.count === 1 ? '' : 's'}${c.serious ? `, ${c.serious} serious` : ''}` });
    if (!flags.length) continue;
    const high = flags.filter((x) => x.level === 'high').length;
    const cls = classOf.get(`${s.classLevel}|${s.section}`);
    rows.push({
      student: { _id: s._id, firstName: s.firstName, lastName: s.lastName, admissionNumber: s.admissionNumber, classLevel: s.classLevel, section: s.section },
      classGroupId: cls?._id || null,
      attendancePercent: pct,
      level: high || flags.length >= 3 ? 'high' : 'watch',
      score: high * 3 + flags.length,
      flags,
    });
  }
  rows.sort((x, y) => y.score - x.score || String(x.student.firstName).localeCompare(String(y.student.firstName)));
  return { windowDays, thresholds: THRESHOLDS, rows };
}

module.exports = {
  staffSettings,
  myAccess,
  findStudents,
  listPickerClasses,
  listClassStudents,
  welfareStaff,
  saveWelfareStaff,
  listIncidents,
  createIncident,
  incidentFile,
  parentIncidentFile,
  updateIncident,
  conductSummary,
  listNotes,
  createNote,
  updateNote,
  caseload,
  listVisits,
  healthCard,
  recordVisit,
  parentConduct,
  parentAcknowledge,
  earlyWarning,
  THRESHOLDS,
};
