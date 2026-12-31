/**
 * School attendance on the student record: a register per class per day (or per period),
 * leave requests, parent alerts for absences, and attendance reports.
 *
 * Attendance % = (present + late + half a day for half_day) / days marked, leaving out
 * days marked "excused". Leave counts as absent, as most Indian boards require.
 */
const { compareClasses } = require('../../utils/classOrder');
const mongoose = require('mongoose');
const DailyAttendance = require('../../models/sis/dailyAttendance.model');
const LeaveRequest = require('../../models/sis/leaveRequest.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const TimetableSlot = require('../../models/sis/timetableSlot.model');
const BellSchedule = require('../../models/sis/bellSchedule.model');
const Substitution = require('../../models/sis/substitution.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const Guardian = require('../../models/sis/guardian.model');
const GuardianLink = require('../../models/sis/guardianLink.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');
const dayText = require('../../utils/dayText');
const { classFor } = require('./courseEnrollment.service');

const { STATUSES } = DailyAttendance;
const TEACHER_EDIT_DAYS = 7;
const WEIGHT = { present: 1, late: 1, half_day: 0.5, absent: 0, leave: 0 };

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

function dayStart(value) {
  const d = new Date(`${String(value || '').slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw httpError(400, 'Invalid date');
  return d;
}

function todayUtc() {
  return dayStart(new Date().toISOString());
}

function isoDay(date) {
  const js = date.getUTCDay();
  return js === 0 ? 7 : js;
}

const isOffice = (user) => ['admin', 'registrar'].includes(permissionRole(user));

async function findClassOr404(tenantId, id) {
  const c = await ClassGroup.findOne({ _id: oid(id, 'class id'), rootAccountId: tenantId }).lean();
  if (!c) throw httpError(404, 'Class not found');
  return c;
}

/** Who may take this register: office staff, the class teacher, or (for a period) whoever teaches or covers it. */
async function assertCanMark(ctx, cls, date, period) {
  if (isOffice(ctx.user)) return;
  const me = String(ctx.actorId);
  if (String(cls.classTeacherId || '') === me) return;
  if (period >= 0) {
    const slot = await TimetableSlot.findOne({ rootAccountId: cls.rootAccountId, classGroupId: cls._id, day: isoDay(date), periodIndex: period }).lean();
    if (slot && String(slot.teacherId || '') === me) return;
    if (slot && (await Substitution.exists({ rootAccountId: cls.rootAccountId, date, timetableSlotId: slot._id, substituteTeacherId: ctx.actorId }))) return;
  }
  throw httpError(403, 'Only the class teacher or the Office can take this register', 'NOT_YOUR_CLASS');
}

async function rosterOf(tenantId, cls) {
  const students = await StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled', classLevel: cls.classLevel, section: cls.section })
    .select('firstName middleName lastName admissionNumber rollNumber')
    .lean();
  return students.sort(
    (a, b) =>
      String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true }) || a.firstName.localeCompare(b.firstName)
  );
}

/** Classes a teacher can take attendance for: class teacher of, or teaches a subject in. */
/** The teaching periods of a class, by name. A subject teacher gets only their own, with the days they teach them. */
function periodsFor(cls, schedules, slots, all) {
  const schedule = schedules.find((s) => String(s._id) === String(cls.bellScheduleId || '')) || schedules[0];
  return (schedule?.periods || [])
    .filter((p) => !p.isBreak)
    .map((p) => ({
      index: p.index,
      label: p.label || `Period ${p.index + 1}`,
      days: all ? null : slots.filter((s) => String(s.classGroupId) === String(cls._id) && s.periodIndex === p.index).map((s) => s.day),
    }))
    .filter((p) => !p.days || p.days.length);
}

async function myClasses(ctx) {
  const tenantId = tenantOf(ctx);
  const office = isOffice(ctx.user);
  const filter = { rootAccountId: tenantId, active: true };
  if (!office) {
    const taught = await ClassSubject.find({ rootAccountId: tenantId, teacherId: ctx.actorId }).distinct('classGroupId');
    filter.$or = [{ classTeacherId: ctx.actorId }, { _id: { $in: taught } }];
  }
  const classes = await ClassGroup.find(filter).lean();
  const slots = office ? [] : await TimetableSlot.find({ rootAccountId: tenantId, teacherId: ctx.actorId, classGroupId: { $in: classes.map((c) => c._id) } }).select('classGroupId day periodIndex').lean();
  const schedules = await BellSchedule.find({ rootAccountId: tenantId }).sort({ isDefault: -1 }).lean();
  const today = todayUtc();
  const marked = await DailyAttendance.find({ rootAccountId: tenantId, date: today, period: -1, classGroupId: { $in: classes.map((c) => c._id) } })
    .select('classGroupId')
    .lean();
  const markedSet = new Set(marked.map((m) => String(m.classGroupId)));
  return classes
    .map((c) => ({
      _id: c._id,
      academicYear: c.academicYear,
      label: c.section ? `${c.classLevel}-${c.section}` : c.classLevel,
      isClassTeacher: String(c.classTeacherId || '') === String(ctx.actorId),
      wholeDay: office || String(c.classTeacherId || '') === String(ctx.actorId),
      periods: periodsFor(c, schedules, slots, office || String(c.classTeacherId || '') === String(ctx.actorId)),
      markedToday: markedSet.has(String(c._id)),
    }))
    .sort((a, b) => Number(b.isClassTeacher) - Number(a.isClassTeacher) || compareClasses(a.label, b.label));
}

async function approvedLeaveOn(tenantId, studentIds, date) {
  const leaves = await LeaveRequest.find({
    rootAccountId: tenantId,
    studentId: { $in: studentIds },
    status: 'approved',
    fromDate: { $lte: date },
    toDate: { $gte: date },
  }).lean();
  return new Map(leaves.map((l) => [String(l.studentId), l]));
}

/** The register for a class and date: the roster, saved marks, and approved leave as a suggestion. */
async function getRegister(ctx, classId, { date, period = -1 } = {}) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classId);
  const d = date ? dayStart(date) : todayUtc();
  const p = Number(period);
  await assertCanMark(ctx, cls, d, p);
  const students = await rosterOf(tenantId, cls);
  const register = await DailyAttendance.findOne({ rootAccountId: tenantId, classGroupId: cls._id, date: d, period: p }).lean();
  const leave = await approvedLeaveOn(tenantId, students.map((s) => s._id), d);
  const saved = new Map((register?.entries || []).map((e) => [String(e.studentId), e]));
  return {
    class: { _id: cls._id, label: cls.section ? `${cls.classLevel}-${cls.section}` : cls.classLevel, academicYear: cls.academicYear },
    date: d,
    period: p,
    marked: Boolean(register),
    markedAt: register?.markedAt || null,
    students: students.map((s) => ({
      ...s,
      status: saved.get(String(s._id))?.status || (leave.has(String(s._id)) ? 'leave' : null),
      note: saved.get(String(s._id))?.note || (leave.has(String(s._id)) ? `Approved leave: ${leave.get(String(s._id)).reason}` : ''),
      onLeave: leave.has(String(s._id)),
    })),
  };
}

async function saveRegister(ctx, classId, { date, period = -1, entries = [] } = {}) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classId);
  const d = date ? dayStart(date) : todayUtc();
  const p = Number(period);
  if (d > todayUtc()) throw httpError(400, 'Attendance cannot be taken for a future date');
  await assertCanMark(ctx, cls, d, p);
  const firstYear = Number(/^\d{4}/.exec(String(cls.academicYear || ''))?.[0]);
  if (firstYear && d.getUTCFullYear() < firstYear) throw httpError(400, `That date is before ${cls.academicYear}. Check the year.`);
  if (!isOffice(ctx.user) && (todayUtc() - d) / 86400000 > TEACHER_EDIT_DAYS) {
    throw httpError(403, `Teachers can change attendance up to ${TEACHER_EDIT_DAYS} days back; ask the Office for older days`, 'TOO_OLD');
  }
  if (!Array.isArray(entries) || !entries.length) throw httpError(400, 'Mark at least one student');
  const roster = await rosterOf(tenantId, cls);
  const inClass = new Set(roster.map((s) => String(s._id)));
  const clean = [];
  const seen = new Set();
  for (const e of entries) {
    const sid = String(e.studentId || '');
    if (!inClass.has(sid)) throw httpError(400, 'A student in the list is not in this class');
    if (seen.has(sid)) continue;
    seen.add(sid);
    if (!STATUSES.includes(e.status)) throw httpError(400, `Status must be one of ${STATUSES.join(', ')}`);
    clean.push({ studentId: oid(sid), status: e.status, note: String(e.note || '').slice(0, 300) });
  }

  const existing = await DailyAttendance.findOne({ rootAccountId: tenantId, classGroupId: cls._id, date: d, period: p });
  let previouslyAbsent = new Set();
  let doc;
  if (existing) {
    const before = new Map(existing.entries.map((e) => [String(e.studentId), e.status]));
    previouslyAbsent = new Set([...before.entries()].filter(([, s]) => s === 'absent').map(([id]) => id));
    const changes = clean.filter((e) => before.get(String(e.studentId)) !== e.status).length;
    const merged = new Map(existing.entries.map((e) => [String(e.studentId), e.toObject ? e.toObject() : e]));
    for (const e of clean) merged.set(String(e.studentId), e);
    existing.entries = [...merged.values()];
    existing.revisions.push({ by: ctx.actorId, changes });
    existing.markedBy = ctx.actorId;
    existing.markedAt = new Date();
    doc = await existing.save();
    if (changes) {
      await recordAuditEvent({
        actorId: ctx.actorId,
        entityType: 'sis.attendance',
        entityId: doc._id,
        action: 'sis.attendance.corrected',
        after: { changes, date: d, period: p },
        ip: ctx.ip,
        requestId: ctx.requestId,
        rootAccountId: tenantId,
      });
    }
  } else {
    doc = await DailyAttendance.create({
      classGroupId: cls._id,
      academicYear: cls.academicYear,
      date: d,
      period: p,
      entries: clean,
      markedBy: ctx.actorId,
      rootAccountId: tenantId,
      accountId: tenantId,
    });
  }

  // Tell parents about new absences on today's day register.
  let alerted = 0;
  if (p === -1 && d.getTime() === todayUtc().getTime()) {
    const newlyAbsent = clean.filter((e) => e.status === 'absent' && !previouslyAbsent.has(String(e.studentId))).map((e) => e.studentId);
    alerted = await alertParents(tenantId, newlyAbsent, d);
    if (alerted) await DailyAttendance.updateOne({ _id: doc._id, rootAccountId: tenantId }, { $set: { alertsSentAt: new Date() } });
  }
  const counts = Object.fromEntries(STATUSES.map((s) => [s, doc.entries.filter((e) => e.status === s).length]));
  require('./webhooks.service').emit(tenantId, 'attendance.marked', { classId: String(cls._id), classLevel: cls.classLevel, section: cls.section, date: d.toISOString().slice(0, 10), period: p, counts });
  return { saved: doc.entries.length, notMarked: roster.length - doc.entries.length, counts, parentsAlerted: alerted };
}

/** In-app alert to each linked parent login that receives messages. SMS/WhatsApp come with the communication hub. */
async function alertParents(tenantId, studentIds, date) {
  if (!studentIds.length) return 0;
  const { createNotification } = require('../notification/notificationCreate.service');
  const links = await GuardianLink.find({ rootAccountId: tenantId, studentId: { $in: studentIds }, receivesCommunication: true }).lean();
  const guardians = await Guardian.find({ rootAccountId: tenantId, _id: { $in: links.map((l) => l.guardianId) }, userId: { $ne: null } }).lean();
  const guardianUser = new Map(guardians.map((g) => [String(g._id), g.userId]));
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: studentIds } }).select('firstName').lean();
  const nameOf = new Map(students.map((s) => [String(s._id), s.firstName]));
  const day = date.toISOString().slice(0, 10);
  let sent = 0;
  for (const link of links) {
    const userId = guardianUser.get(String(link.guardianId));
    if (!userId) continue;
    const n = await createNotification(userId, {
      type: 'system',
      title: 'Absent today',
      message: `${nameOf.get(String(link.studentId)) || 'Your child'} was marked absent today (${dayText(date)}). Please contact the class teacher if this is not expected.`,
      priority: 'high',
      metadata: { kind: 'sis_absence', studentId: String(link.studentId), date: day },
      dedupeKey: `sis-absence:${link.studentId}:${day}:${userId}`,
    });
    if (n) sent += 1;
  }
  return sent;
}

// ——— Reports ———

function pct(weighted, counted) {
  return counted ? Math.round((weighted / counted) * 1000) / 10 : null;
}

function summarise(entries) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  let weighted = 0;
  let counted = 0;
  for (const status of entries) {
    counts[status] += 1;
    if (status === 'excused') continue;
    counted += 1;
    weighted += WEIGHT[status] ?? 0;
  }
  return { counts, daysCounted: counted, percent: pct(weighted, counted) };
}

/** Month register for a class: a row per student, a column per marked day, and each student's %. */
async function classMonth(ctx, classId, { month } = {}) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classId);
  if (!isOffice(ctx.user) && String(cls.classTeacherId || '') !== String(ctx.actorId)) throw httpError(403, 'Only the class teacher or the Office can see this', 'NOT_YOUR_CLASS');
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : new Date().toISOString().slice(0, 7);
  const from = dayStart(`${m}-01`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const registers = await DailyAttendance.find({ rootAccountId: tenantId, classGroupId: cls._id, period: -1, date: { $gte: from, $lt: to } })
    .sort({ date: 1 })
    .lean();
  const students = await rosterOf(tenantId, cls);
  const days = registers.map((r) => r.date.toISOString().slice(0, 10));
  const rows = students.map((s) => {
    const marks = registers.map((r) => r.entries.find((e) => String(e.studentId) === String(s._id))?.status || null);
    return { student: s, marks, ...summarise(marks.filter(Boolean)) };
  });
  return { class: { _id: cls._id, label: cls.section ? `${cls.classLevel}-${cls.section}` : cls.classLevel }, month: m, days, rows };
}

/** One student's attendance between two dates (default: this academic year so far). */
async function studentSummary(ctx, studentId, { from, to } = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(studentId, 'student id');
  if (!(await StudentRecord.exists({ _id: sid, rootAccountId: tenantId }))) throw httpError(404, 'Student not found');
  const filter = { rootAccountId: tenantId, period: -1, 'entries.studentId': sid };
  if (from || to) filter.date = { ...(from ? { $gte: dayStart(from) } : {}), ...(to ? { $lte: dayStart(to) } : {}) };
  const registers = await DailyAttendance.find(filter).select('date entries').sort({ date: 1 }).lean();
  const marks = registers.map((r) => ({ date: r.date, status: r.entries.find((e) => String(e.studentId) === String(sid)).status }));
  const byMonth = new Map();
  for (const x of marks) {
    const m = x.date.toISOString().slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push(x.status);
  }
  return {
    ...summarise(marks.map((x) => x.status)),
    months: [...byMonth].map(([month, statuses]) => ({ month, ...summarise(statuses) })),
    recentAbsences: marks.filter((x) => ['absent', 'leave'].includes(x.status)).slice(-10).reverse(),
  };
}

/** Today across the school: which classes have taken the register, and who is absent. */
async function schoolDay(ctx, { date } = {}) {
  const tenantId = tenantOf(ctx);
  const d = date ? dayStart(date) : todayUtc();
  const classes = await ClassGroup.find({ rootAccountId: tenantId, active: true }).lean();
  const registers = await DailyAttendance.find({ rootAccountId: tenantId, date: d, period: -1 }).lean();
  const byClass = new Map(registers.map((r) => [String(r.classGroupId), r]));
  const absentIds = registers.flatMap((r) => r.entries.filter((e) => e.status === 'absent').map((e) => e.studentId));
  const absentees = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: absentIds } }).select('firstName lastName classLevel section admissionNumber').lean();
  const rows = classes
    .map((c) => {
      const r = byClass.get(String(c._id));
      return {
        classGroupId: c._id,
        label: c.section ? `${c.classLevel}-${c.section}` : c.classLevel,
        marked: Boolean(r),
        ...(r ? summarise(r.entries.map((e) => e.status)) : { counts: null, percent: null }),
      };
    })
    .sort((a, b) => compareClasses(a.label, b.label));
  return { date: d, classes: rows, notMarked: rows.filter((r) => !r.marked).map((r) => r.label), absentees };
}

/** Students under a threshold (default 75%) over a period. */
async function lowAttendance(ctx, { from, to, threshold = 75 } = {}) {
  const tenantId = tenantOf(ctx);
  const match = { rootAccountId: tenantId, period: -1 };
  if (from || to) match.date = { ...(from ? { $gte: dayStart(from) } : {}), ...(to ? { $lte: dayStart(to) } : {}) };
  const rows = await DailyAttendance.aggregate([
    { $match: match },
    { $unwind: '$entries' },
    { $match: { 'entries.status': { $ne: 'excused' } } },
    {
      $group: {
        _id: '$entries.studentId',
        counted: { $sum: 1 },
        weighted: {
          $sum: {
            $switch: {
              branches: [
                { case: { $in: ['$entries.status', ['present', 'late']] }, then: 1 },
                { case: { $eq: ['$entries.status', 'half_day'] }, then: 0.5 },
              ],
              default: 0,
            },
          },
        },
      },
    },
  ]);
  const limit = Number(threshold) || 75;
  const low = rows.map((r) => ({ studentId: r._id, daysCounted: r.counted, percent: pct(r.weighted, r.counted) })).filter((r) => r.percent < limit);
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: low.map((r) => r.studentId) } })
    .select('firstName lastName classLevel section admissionNumber status')
    .lean();
  const byId = new Map(students.map((s) => [String(s._id), s]));
  return low
    .filter((r) => byId.get(String(r.studentId))?.status === 'enrolled')
    .map((r) => ({ ...r, student: byId.get(String(r.studentId)) }))
    .sort((a, b) => a.percent - b.percent);
}

// ——— Leave ———

async function classTeacherOf(tenantId, studentId) {
  const s = await StudentRecord.findOne({ _id: studentId, rootAccountId: tenantId }).select('classLevel section classYear').lean();
  if (!s) return { student: null, cls: null };
  const cls = await classFor(tenantId, s);
  return { student: s, cls };
}

async function requestLeave(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(body.studentId, 'student id');
  const { student, cls } = await classTeacherOf(tenantId, sid);
  if (!student) throw httpError(404, 'Student not found');
  if (!isOffice(ctx.user) && String(cls?.classTeacherId || '') !== String(ctx.actorId) && !(await isGuardianOf(tenantId, ctx.actorId, sid))) {
    throw httpError(403, 'You cannot request leave for this student');
  }
  const fromDate = dayStart(body.fromDate);
  const toDate = dayStart(body.toDate || body.fromDate);
  if (toDate < fromDate) throw httpError(400, 'Leave must end on or after the day it starts');
  if ((toDate - fromDate) / 86400000 > 60) throw httpError(400, 'Leave longer than 60 days needs the Office');
  if (!String(body.reason || '').trim()) throw httpError(400, 'Give a reason for the leave');
  if (await LeaveRequest.exists({ rootAccountId: tenantId, studentId: sid, status: { $in: ['pending', 'approved'] }, fromDate: { $lte: toDate }, toDate: { $gte: fromDate } })) {
    throw httpError(409, 'Leave is already recorded for some of these days');
  }
  const doc = await LeaveRequest.create({
    studentId: sid,
    fromDate,
    toDate,
    reason: body.reason,
    type: body.type,
    requestedBy: ctx.actorId,
    // Office and class teachers record leave already agreed with the family.
    status: isOffice(ctx.user) || String(cls?.classTeacherId || '') === String(ctx.actorId) ? 'approved' : 'pending',
    decidedBy: isOffice(ctx.user) || String(cls?.classTeacherId || '') === String(ctx.actorId) ? ctx.actorId : null,
    decidedAt: isOffice(ctx.user) || String(cls?.classTeacherId || '') === String(ctx.actorId) ? new Date() : null,
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  return doc.toObject();
}

async function isGuardianOf(tenantId, userId, studentId) {
  const guardian = await Guardian.findOne({ rootAccountId: tenantId, userId }).select('_id').lean();
  if (!guardian) return false;
  return Boolean(await GuardianLink.exists({ rootAccountId: tenantId, guardianId: guardian._id, studentId }));
}

async function listLeave(ctx, { status, classId } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (status) filter.status = String(status);
  let classFilter = null;
  if (classId) classFilter = await findClassOr404(tenantId, classId);
  if (!isOffice(ctx.user)) {
    const mine = await ClassGroup.find({ rootAccountId: tenantId, classTeacherId: ctx.actorId, active: true }).lean();
    const allowed = classFilter ? mine.filter((c) => String(c._id) === String(classFilter._id)) : mine;
    if (!allowed.length) return [];
    const ids = await StudentRecord.find({ rootAccountId: tenantId, $or: allowed.map((c) => ({ classLevel: c.classLevel, section: c.section })) }).distinct('_id');
    filter.studentId = { $in: ids };
  } else if (classFilter) {
    filter.studentId = { $in: await StudentRecord.find({ rootAccountId: tenantId, classLevel: classFilter.classLevel, section: classFilter.section }).distinct('_id') };
  }
  const rows = await LeaveRequest.find(filter).sort({ fromDate: -1 }).limit(200).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: rows.map((r) => r.studentId) } }).select('firstName lastName classLevel section').lean();
  const byId = new Map(students.map((s) => [String(s._id), s]));
  return rows.map((r) => ({ ...r, student: byId.get(String(r.studentId)) || null }));
}

async function decideLeave(ctx, id, { status, note } = {}) {
  const tenantId = tenantOf(ctx);
  if (!['approved', 'rejected'].includes(status)) throw httpError(400, 'Choose approve or reject');
  const doc = await LeaveRequest.findOne({ _id: oid(id, 'leave id'), rootAccountId: tenantId });
  if (!doc) throw httpError(404, 'Leave request not found');
  if (doc.status !== 'pending') throw httpError(409, 'This request was already decided');
  const { cls } = await classTeacherOf(tenantId, doc.studentId);
  if (!isOffice(ctx.user) && String(cls?.classTeacherId || '') !== String(ctx.actorId)) throw httpError(403, 'Only the class teacher or the Office can decide this');
  doc.status = status;
  doc.decidedBy = ctx.actorId;
  doc.decidedAt = new Date();
  doc.decisionNote = String(note || '').slice(0, 500);
  await doc.save();
  return doc.toObject();
}

module.exports = {
  STATUSES,
  TEACHER_EDIT_DAYS,
  myClasses,
  getRegister,
  saveRegister,
  classMonth,
  studentSummary,
  schoolDay,
  lowAttendance,
  requestLeave,
  listLeave,
  decideLeave,
  summarise,
};
