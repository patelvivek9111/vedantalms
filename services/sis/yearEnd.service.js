/**
 * The end of the school year, one class at a time: next year's classes, who moves where,
 * who passes out, and whether the new year's bills are made. The moves themselves, and the
 * record kept of each one, are in exams.service `promote`.
 */
const { compareClasses } = require('../../utils/classOrder');
const mongoose = require('mongoose');
const ClassGroup = require('../../models/sis/classGroup.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const PromotionRecord = require('../../models/sis/promotionRecord.model');
const AdmissionCycle = require('../../models/sis/admissionCycle.model');
const AdmissionApplication = require('../../models/sis/admissionApplication.model');
const FeeDemand = require('../../models/sis/feeDemand.model');
const Certificate = require('../../models/sis/certificate.model');
const { recordAuditEvent } = require('../academicAudit.service');
const { withTransaction } = require('../../utils/withTransaction');
const exams = require('./exams.service');

const YEAR = /^20\d{2}-\d{2}$/;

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

const label = (c) => (c.section ? `${c.classLevel}-${c.section}` : c.classLevel);
const key = (level, section) => `${String(level || '').trim()}|${String(section || '').trim().toUpperCase()}`;
const byClass = (a, b) => compareClasses(a.classLevel, b.classLevel) || a.section.localeCompare(b.section);

/** Indian school years start in April: 2026-27 runs April 2026 to March 2027. */
function yearStarting(y) {
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

async function classesOf(tenantId, academicYear) {
  const rows = await ClassGroup.find({ rootAccountId: tenantId, academicYear, active: { $ne: false } }).lean();
  return rows.map((c) => ({ ...c, section: c.section || '', label: label(c) })).sort(byClass);
}

/** Children already admitted for a later year. They sit in next year's class from the day they are admitted, so year end must leave them alone. */
async function joinersAfter(tenantId, year) {
  const { yearOf } = require('./admissions.service');
  const cycles = await AdmissionCycle.find({ rootAccountId: tenantId }).select('name academicYear').lean();
  const later = cycles.filter((c) => yearOf(c) > year).map((c) => c._id);
  const nextStart = new Date(Date.UTC(Number(year.slice(0, 4)) + 1, 3, 1));
  const [admitted, dated] = await Promise.all([
    AdmissionApplication.distinct('studentRecordId', { rootAccountId: tenantId, cycleId: { $in: later }, stage: 'enrolled' }),
    StudentRecord.distinct('_id', { rootAccountId: tenantId, status: 'enrolled', admissionDate: { $gte: nextStart } }),
  ]);
  return new Set([...admitted, ...dated].filter(Boolean).map(String));
}

/** Everyone still waiting for a decision for this year. */
async function undecided(tenantId, year, match = {}) {
  const [students, decided, joiners] = await Promise.all([
    StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled', ...match }).select('firstName middleName lastName admissionNumber rollNumber classLevel section').lean(),
    PromotionRecord.distinct('studentId', { rootAccountId: tenantId, academicYear: year }),
    joinersAfter(tenantId, year),
  ]);
  const done = new Set(decided.map(String));
  return students.filter((s) => !done.has(String(s._id)) && !joiners.has(String(s._id)));
}

/**
 * The class after this one. Empty text when it cannot be worked out from the name.
 * Null when this is the school's last class: class 12, or its highest class when next year has nothing above it.
 */
function levelAfter(level, thisYear, nextYear) {
  const next = exams.nextClass(level);
  if (!next) return next;
  const levels = new Set(nextYear.map((c) => c.classLevel));
  if (levels.has(next)) return next;
  const highest = Math.max(...thisYear.map((c) => Number(c.classLevel)).filter(Number.isFinite));
  return Number(level) === highest ? null : next;
}

async function overviewFor(ctx, tenantId, year) {
  const nextYear = exams.nextYear(year);
  const [classes, nextClasses, waiting, records, plans] = await Promise.all([
    classesOf(tenantId, year),
    classesOf(tenantId, nextYear),
    undecided(tenantId, year),
    PromotionRecord.find({ rootAccountId: tenantId, academicYear: year }).select('fromClass fromSection').lean(),
    require('./fees.service').planProgress(ctx, nextYear),
  ]);
  const count = (rows, level, section) => {
    const m = new Map();
    for (const r of rows) m.set(key(r[level], r[section]), (m.get(key(r[level], r[section])) || 0) + 1);
    return m;
  };
  const waitingIn = count(waiting, 'classLevel', 'section');
  const decidedIn = count(records, 'fromClass', 'fromSection');
  const known = new Set(classes.map((c) => key(c.classLevel, c.section)));
  return {
    year,
    nextYear,
    classes: classes.map((c) => ({
      _id: c._id,
      label: c.label,
      classLevel: c.classLevel,
      waiting: waitingIn.get(key(c.classLevel, c.section)) || 0,
      decided: decidedIn.get(key(c.classLevel, c.section)) || 0,
      passesOut: levelAfter(c.classLevel, classes, nextClasses) === null,
    })),
    nextClasses: nextClasses.map((c) => ({ _id: c._id, label: c.label, classLevel: c.classLevel, section: c.section })),
    /** Enrolled students whose class is not set up this year, so no class below includes them. */
    noClass: waiting.filter((s) => !known.has(key(s.classLevel, s.section))).map((s) => ({ _id: s._id, name: [s.firstName, s.lastName].filter(Boolean).join(' '), label: s.classLevel ? label(s) : '' })),
    waiting: waiting.length,
    plans,
  };
}

/** Where year end stands. From April to July the year that just finished is shown until every student in it is decided. */
async function overview(ctx, { year } = {}) {
  const tenantId = tenantOf(ctx);
  const now = new Date();
  const month = now.getUTCMonth();
  const current = yearStarting(month >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1);
  const last = yearStarting(Number(current.slice(0, 4)) - 1);
  if (year && !YEAR.test(year)) throw httpError(400, 'Choose a school year');
  const years = [last, current];
  if (year) return { ...(await overviewFor(ctx, tenantId, year)), years };
  if (month >= 3 && month <= 6) {
    const before = await overviewFor(ctx, tenantId, last);
    if (before.classes.some((c) => c.waiting)) return { ...before, years };
  }
  return { ...(await overviewFor(ctx, tenantId, current)), years };
}

/** Set up next year's classes with the same names, rooms and sizes as this year's. Ones already there are left alone. */
async function copyClasses(ctx, { year } = {}) {
  const tenantId = tenantOf(ctx);
  if (!YEAR.test(String(year || ''))) throw httpError(400, 'Choose a school year');
  const to = exams.nextYear(year);
  const from = await classesOf(tenantId, year);
  if (!from.length) throw httpError(409, `No classes are set up for ${year}`);
  const have = new Set((await ClassGroup.find({ rootAccountId: tenantId, academicYear: to }).lean()).map((c) => key(c.classLevel, c.section)));
  const fresh = from.filter((c) => !have.has(key(c.classLevel, c.section)));
  if (fresh.length) {
    await ClassGroup.insertMany(
      fresh.map((c) => ({ academicYear: to, classLevel: c.classLevel, section: c.section, room: c.room, capacity: c.capacity, bellScheduleId: c.bellScheduleId || null, rootAccountId: tenantId, accountId: tenantId }))
    );
  }
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.class', entityId: to, action: 'sis.class.copied_to_next_year', after: { from: year, count: fresh.length }, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return { created: fresh.length, year: to };
}

async function classOr404(tenantId, id) {
  const c = await ClassGroup.findOne({ rootAccountId: tenantId, _id: oid(id, 'class') }).lean();
  if (!c) throw httpError(404, 'Class not found');
  return { ...c, section: c.section || '', label: label(c) };
}

/**
 * What a student's year result means for the decision.
 * `flag`: missing (marks not entered), failed, supplementary (failed few enough subjects to sit again), or empty.
 * Below the school's "stay back from" class a failed year is shown, but the student still moves up.
 */
function readResult(results, student, classLevel) {
  const r = results.byStudent.get(String(student._id));
  if (!r) return null;
  const flag = r.missing.length ? 'missing' : r.result === 'needs_improvement' ? 'failed' : r.result === 'compartment' ? 'supplementary' : '';
  return { ...r, flag, canStayBack: Number(classLevel) >= results.stayBackFrom };
}

/** Whether staff must say they have checked before this student moves on. */
const needsCheck = (r, passesOut) => Boolean(r) && (r.flag === 'missing' || (r.flag === 'failed' && r.canStayBack) || (passesOut && Boolean(r.flag)));

/** One class: who is waiting, with where each would go, and who is decided. */
async function classDetail(ctx, classId) {
  const tenantId = tenantOf(ctx);
  const cls = await classOr404(tenantId, classId);
  const [thisYear, nextClasses, waiting, records] = await Promise.all([
    classesOf(tenantId, cls.academicYear),
    classesOf(tenantId, exams.nextYear(cls.academicYear)),
    undecided(tenantId, cls.academicYear, { classLevel: cls.classLevel, section: cls.section }),
    PromotionRecord.find({ rootAccountId: tenantId, academicYear: cls.academicYear, fromClass: cls.classLevel, fromSection: cls.section }).lean(),
  ]);
  const level = levelAfter(cls.classLevel, thisYear, nextClasses);
  const targets = level ? nextClasses.filter((c) => c.classLevel === level) : [];
  // The same section when next year has it, or the only one. Otherwise staff choose, as when class 10 splits into streams.
  const target = targets.find((c) => c.section === cls.section) || (targets.length === 1 ? targets[0] : null);
  const suggested = level === null ? 'out' : String(target?._id || '');
  const sameLevel = nextClasses.filter((c) => c.classLevel === cls.classLevel);
  const stay = sameLevel.find((c) => c.section === cls.section) || (sameLevel.length === 1 ? sameLevel[0] : null);
  const results = await exams.yearResults(tenantId, cls, waiting);
  const suggestFor = (r) => {
    if (r?.flag === 'missing') return '';
    if (r?.flag === 'failed' && r.canStayBack) return String(stay?._id || '');
    return suggested;
  };
  const people = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: records.map((r) => r.studentId) } }).select('firstName middleName lastName admissionNumber').lean();
  const personOf = new Map(people.map((p) => [String(p._id), p]));
  return {
    class: { _id: cls._id, label: cls.label, classLevel: cls.classLevel, academicYear: cls.academicYear },
    nextLevel: level,
    /** A next-year class id, "out" for passing out, or empty when staff must choose. */
    suggested,
    /** Where the results come from: exams, courses (signed-off course grades), or null when there are none. */
    resultsFrom: results.source,
    /** Exams for this class whose marks can still change. */
    openExams: results.open,
    waiting: waiting
      .sort((a, b) => String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true }) || a.firstName.localeCompare(b.firstName))
      .map((s) => {
        const r = readResult(results, s, cls.classLevel);
        return { _id: s._id, firstName: s.firstName, middleName: s.middleName, lastName: s.lastName, admissionNumber: s.admissionNumber, rollNumber: s.rollNumber, result: r, suggested: suggestFor(r) };
      }),
    decided: records
      .filter((r) => personOf.has(String(r.studentId)))
      .map((r) => ({ student: personOf.get(String(r.studentId)), result: r.result, percent: r.percent ?? null, to: r.result === 'graduated' ? '' : label({ classLevel: r.toClass, section: r.toSection }) }))
      .sort((a, b) => a.student.firstName.localeCompare(b.student.firstName)),
  };
}

/** Move the students of a class. `moves` is [{ studentId, to }], where `to` is a next-year class id or "out".
 * Students left out of `moves` stay undecided. `checked` says staff looked at the ones moving on without a clear pass. */
async function decide(ctx, classId, { moves, checked } = {}) {
  const tenantId = tenantOf(ctx);
  const cls = await classOr404(tenantId, classId);
  if (!Array.isArray(moves) || !moves.length) throw httpError(400, 'No students to move');
  const nextClasses = new Map((await classesOf(tenantId, exams.nextYear(cls.academicYear))).map((c) => [String(c._id), c]));
  const students = await undecided(tenantId, cls.academicYear, { classLevel: cls.classLevel, section: cls.section });
  const waiting = new Map(students.map((s) => [String(s._id), s]));
  const results = await exams.yearResults(tenantId, cls, students);
  const unclear = [];
  // Check every row before moving anyone.
  const rows = moves.map((m) => {
    if (!waiting.has(String(m.studentId))) throw httpError(409, 'This class changed while you were deciding. Reload the page and try again.', 'CONFLICT');
    const r = readResult(results, waiting.get(String(m.studentId)), cls.classLevel);
    const percent = r?.percent ?? null;
    if (m.to === 'out') {
      if (needsCheck(r, true)) unclear.push(m.studentId);
      return { studentId: m.studentId, result: 'graduated', percent };
    }
    const to = nextClasses.get(String(m.to || ''));
    if (!to) throw httpError(400, 'Choose where every student goes next year', 'CLASS_REQUIRED');
    const stays = to.classLevel === cls.classLevel;
    if (!stays && needsCheck(r, false)) unclear.push(m.studentId);
    return { studentId: m.studentId, result: stays ? 'detained' : r?.flag === 'supplementary' ? 'compartment' : 'promoted', percent, toClass: to.classLevel, toSection: to.section };
  });
  if ((unclear.length || (results.source === 'exams' && results.open.length)) && checked !== true) {
    throw httpError(409, 'Some results are not a clear pass or can still change. Check them, then confirm again.', 'CHECK_RESULTS');
  }
  return exams.promote(ctx, classId, { moves: rows });
}

/** Take back one decision, while the student is still where it put them and nothing has been built on it. */
async function undo(ctx, studentId, { year } = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(studentId, 'student');
  const [record, student] = await Promise.all([
    PromotionRecord.findOne({ rootAccountId: tenantId, academicYear: String(year || ''), studentId: sid }).lean(),
    StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).lean(),
  ]);
  if (!record || !student) throw httpError(404, 'There is no year-end decision for this student');
  const passedOut = record.result === 'graduated';
  const inPlace = passedOut ? student.status === 'alumni' : student.status === 'enrolled' && key(student.classLevel, student.section) === key(record.toClass, record.toSection);
  if (!inPlace) throw httpError(409, 'This student’s record has changed since. Change the class on the student record instead.', 'CHANGED');
  if (await Certificate.exists({ rootAccountId: tenantId, studentId: sid, type: 'tc', status: 'issued' })) throw httpError(409, 'A transfer certificate has been issued. The school admin has to cancel it first.', 'TC_EXISTS');
  if (await FeeDemand.exists({ rootAccountId: tenantId, studentId: sid, academicYear: exams.nextYear(record.academicYear), status: { $ne: 'cancelled' } })) {
    throw httpError(409, `This student already has bills for ${exams.nextYear(record.academicYear)}. Ask the accountant to cancel them first.`, 'BILLED');
  }
  await withTransaction(async (session) => {
    await PromotionRecord.deleteOne({ rootAccountId: tenantId, _id: record._id }, { session });
    await StudentRecord.updateOne(
      { rootAccountId: tenantId, _id: sid },
      { $set: { classLevel: record.fromClass, section: record.fromSection, classYear: record.academicYear, rollNumber: record.fromRollNumber || '', ...(passedOut ? { status: 'enrolled', leftDate: null } : {}) } },
      { session }
    );
  });
  const courses = require('./courseEnrollment.service');
  await courses.safely(courses.syncStudent({ tenantId, studentId: sid, actorId: ctx.actorId }));
  await recordAuditEvent({ actorId: ctx.actorId, entityType: 'sis.student', entityId: sid, action: 'sis.exams.promotion_undone', before: { result: record.result, toClass: record.toClass, toSection: record.toSection }, after: { classLevel: record.fromClass, section: record.fromSection }, severity: 'warning', ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
  return { undone: true };
}

module.exports = { overview, copyClasses, classDetail, decide, undo };
