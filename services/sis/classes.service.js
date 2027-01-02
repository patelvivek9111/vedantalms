/**
 * Classes, subjects, bell schedules, the weekly timetable and substitutions for schools.
 *
 * Clash rules: a teacher, a room and a class can each be in one place per day and period.
 * They are enforced here (with clear messages) and by unique indexes as a backstop.
 */
const { compareClasses } = require('../../utils/classOrder');
const mongoose = require('mongoose');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const BellSchedule = require('../../models/sis/bellSchedule.model');
const TimetableSlot = require('../../models/sis/timetableSlot.model');
const Substitution = require('../../models/sis/substitution.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const User = require('../../models/user.model');
const Course = require('../../models/course.model');
const { recordAuditEvent } = require('../academicAudit.service');

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TEACHING_ROLES = ['teacher', 'teaching_assistant', 'admin', 'registrar'];

function httpError(status, message, code, extra) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  if (extra) err.extra = extra;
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

function audit(ctx, entityType, entityId, action, extra = {}) {
  return recordAuditEvent({
    actorId: ctx.actorId,
    entityType,
    entityId,
    action,
    ip: ctx.ip,
    requestId: ctx.requestId,
    rootAccountId: ctx.tenantId,
    ...extra,
  });
}

function pick(body, fields) {
  const out = {};
  for (const f of fields) if (body[f] !== undefined) out[f] = body[f];
  return out;
}

async function assertTeacher(tenantId, teacherId) {
  if (teacherId === undefined) return undefined;
  if (teacherId === null || teacherId === '') return null;
  const user = await User.findOne({ _id: oid(teacherId, 'teacher id'), rootAccountId: tenantId }).select('_id role').lean();
  if (!user || !TEACHING_ROLES.includes(user.role)) throw httpError(400, 'Teacher not found in this school');
  return user._id;
}

async function teacherNames(ids) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return {};
  const users = await User.find({ _id: { $in: unique } }).select('firstName lastName').lean();
  return Object.fromEntries(users.map((u) => [String(u._id), [u.firstName, u.lastName].filter(Boolean).join(' ')]));
}

/** Teachers in this school, for pickers. Names only. */
async function listTeachers(ctx) {
  const tenantId = tenantOf(ctx);
  const users = await User.find({ rootAccountId: tenantId, role: { $in: ['teacher', 'teaching_assistant'] }, accountStatus: { $ne: 'suspended' } })
    .select('firstName lastName')
    .sort({ firstName: 1, lastName: 1 })
    .lean();
  return users.map((u) => ({ _id: u._id, name: [u.firstName, u.lastName].filter(Boolean).join(' ') }));
}

// ——— Classes ———

const CLASS_FIELDS = ['academicYear', 'classLevel', 'section', 'room', 'capacity', 'active'];

async function listClasses(ctx, { academicYear } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (academicYear) filter.academicYear = String(academicYear);
  const classes = await ClassGroup.find(filter).lean();
  classes.sort(
    (a, b) =>
      a.academicYear.localeCompare(b.academicYear) ||
      compareClasses(a.classLevel, b.classLevel) ||
      a.section.localeCompare(b.section)
  );
  const counts = await StudentRecord.aggregate([
    { $match: { rootAccountId: tenantId, status: 'enrolled' } },
    { $group: { _id: { c: '$classLevel', s: '$section' }, n: { $sum: 1 } } },
  ]);
  const countOf = Object.fromEntries(counts.map((c) => [`${c._id.c}|${(c._id.s || '').toUpperCase()}`, c.n]));
  const names = await teacherNames(classes.map((c) => c.classTeacherId));
  return classes.map((c) => ({
    ...c,
    label: c.section ? `${c.classLevel}-${c.section}` : c.classLevel,
    studentCount: countOf[`${c.classLevel}|${String(c.section || '').toUpperCase()}`] || 0,
    classTeacherName: c.classTeacherId ? names[String(c.classTeacherId)] || '' : '',
  }));
}

function classPairKey(classLevel, section) {
  return `${String(classLevel || '').trim()}|${String(section || '').trim().toUpperCase()}`;
}

/** Class levels from Timetable classes and from enrolled student records, so filters never hide a class. */
async function listClassLevels(ctx, { academicYear } = {}) {
  const tenantId = tenantOf(ctx);
  const classFilter = { rootAccountId: tenantId, active: { $ne: false } };
  if (academicYear) classFilter.academicYear = String(academicYear);
  const [fromClasses, fromStudents] = await Promise.all([
    ClassGroup.distinct('classLevel', classFilter),
    StudentRecord.distinct('classLevel', { rootAccountId: tenantId, status: 'enrolled' }),
  ]);
  return [...new Set([...fromClasses, ...fromStudents].map((x) => String(x || '').trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
}

/** Enrolled students whose class and section have no matching Timetable class. */
async function listUnplacedClasses(ctx, { academicYear } = {}) {
  const tenantId = tenantOf(ctx);
  const classFilter = { rootAccountId: tenantId, active: { $ne: false } };
  if (academicYear) classFilter.academicYear = String(academicYear);
  const [classes, pairs] = await Promise.all([
    ClassGroup.find(classFilter).select('classLevel section').lean(),
    StudentRecord.aggregate([
      { $match: { rootAccountId: tenantId, status: 'enrolled', classLevel: { $nin: [null, ''] } } },
      { $group: { _id: { c: '$classLevel', s: '$section' }, n: { $sum: 1 } } },
    ]),
  ]);
  const known = new Set(classes.map((c) => classPairKey(c.classLevel, c.section)));
  return pairs
    .map((p) => ({
      classLevel: String(p._id.c || '').trim(),
      section: String(p._id.s || '').trim(),
      studentCount: p.n,
    }))
    .filter((p) => p.classLevel && !known.has(classPairKey(p.classLevel, p.section)))
    .map((p) => ({
      ...p,
      label: p.section ? `${p.classLevel}-${p.section}` : p.classLevel,
    }))
    .sort((a, b) => compareClasses(a.label, b.label));
}

async function createClass(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const fields = pick(body, CLASS_FIELDS);
  const classTeacherId = await assertTeacher(tenantId, body.classTeacherId);
  const dupe = await ClassGroup.exists({
    rootAccountId: tenantId,
    academicYear: String(fields.academicYear || ''),
    classLevel: String(fields.classLevel || '').trim(),
    section: String(fields.section || '').trim().toUpperCase(),
  });
  if (dupe) throw httpError(409, 'That class and section already exist for this year', 'DUPLICATE');
  const doc = await ClassGroup.create({ ...fields, classTeacherId: classTeacherId || null, rootAccountId: tenantId, accountId: tenantId });
  await audit(ctx, 'sis.class', doc._id, 'sis.class.created', { after: doc.toObject() });
  return doc.toObject();
}

/** Create many sections at once, e.g. classes 1 to 5 with sections A and B. Skips ones that exist. */
async function createClassesBulk(ctx, { academicYear, classLevels = [], sections = [''] } = {}) {
  const tenantId = tenantOf(ctx);
  if (!academicYear) throw httpError(400, 'Academic year is required');
  const created = [];
  for (const level of classLevels.map((l) => String(l).trim()).filter(Boolean)) {
    for (const sec of (sections.length ? sections : ['']).map((s) => String(s).trim().toUpperCase())) {
      if (await ClassGroup.exists({ rootAccountId: tenantId, academicYear, classLevel: level, section: sec })) continue;
      created.push(await ClassGroup.create({ academicYear, classLevel: level, section: sec, rootAccountId: tenantId, accountId: tenantId }));
    }
  }
  await audit(ctx, 'sis.class', String(academicYear), 'sis.class.bulk_created', { after: { count: created.length } });
  return { created: created.length };
}

async function findClassOr404(tenantId, id) {
  const c = await ClassGroup.findOne({ _id: oid(id, 'class id'), rootAccountId: tenantId });
  if (!c) throw httpError(404, 'Class not found');
  return c;
}

async function updateClass(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const doc = await findClassOr404(tenantId, id);
  const before = doc.toObject();
  doc.set(pick(body, ['room', 'capacity', 'active']));
  const classTeacherId = await assertTeacher(tenantId, body.classTeacherId);
  if (classTeacherId !== undefined) doc.classTeacherId = classTeacherId;
  if (body.bellScheduleId !== undefined) {
    if (body.bellScheduleId && !(await BellSchedule.exists({ _id: oid(body.bellScheduleId), rootAccountId: tenantId }))) {
      throw httpError(400, 'Bell schedule not found');
    }
    doc.bellScheduleId = body.bellScheduleId || null;
  }
  await doc.save();
  await audit(ctx, 'sis.class', doc._id, 'sis.class.updated', { before, after: doc.toObject() });
  return doc.toObject();
}

/** Remove a class section, its subjects and timetable. Blocked while students are still in that class. */
async function deleteClass(ctx, id) {
  const tenantId = tenantOf(ctx);
  const doc = await findClassOr404(tenantId, id);
  const students = await StudentRecord.countDocuments({
    rootAccountId: tenantId,
    status: 'enrolled',
    classLevel: doc.classLevel,
    section: doc.section,
  });
  if (students > 0) {
    throw httpError(409, `Move or withdraw the ${students} student${students === 1 ? '' : 's'} in this class first`, 'HAS_STUDENTS');
  }
  // A class with attendance or marks is part of students' records (report cards, transcripts,
  // certificates). Keep it, hidden from this year's lists, instead of deleting it.
  const DailyAttendance = require('../../models/sis/dailyAttendance.model');
  const ExamMark = require('../../models/sis/examMark.model');
  const hasHistory =
    (await DailyAttendance.exists({ rootAccountId: tenantId, classGroupId: doc._id })) || (await ExamMark.exists({ rootAccountId: tenantId, classGroupId: doc._id }));
  if (hasHistory) {
    if (doc.active !== false) {
      doc.active = false;
      await doc.save();
      await audit(ctx, 'sis.class', doc._id, 'sis.class.archived', { before: { active: true }, after: { active: false } });
    }
    return {
      removed: false,
      archived: true,
      message: 'This class has attendance or marks, so it was archived instead of deleted. Its records stay on the students’ report cards.',
    };
  }
  const subjectIds = await ClassSubject.find({ rootAccountId: tenantId, classGroupId: doc._id }).distinct('_id');
  const slotIds = await TimetableSlot.find({ rootAccountId: tenantId, classGroupId: doc._id }).distinct('_id');
  if (slotIds.length) await Substitution.deleteMany({ rootAccountId: tenantId, timetableSlotId: { $in: slotIds } });
  await TimetableSlot.deleteMany({ rootAccountId: tenantId, classGroupId: doc._id });
  if (subjectIds.length) await ClassSubject.deleteMany({ rootAccountId: tenantId, _id: { $in: subjectIds } });
  await ClassGroup.deleteOne({ _id: doc._id, rootAccountId: tenantId });
  await audit(ctx, 'sis.class', doc._id, 'sis.class.deleted', {
    before: doc.toObject(),
    severity: 'warning',
    metadata: { removedSubjects: subjectIds.length, removedSlots: slotIds.length },
  });
  return { removed: true };
}

/** Students in a class (enrolled StudentRecords with matching class and section). */
async function classRoster(ctx, id) {
  const tenantId = tenantOf(ctx);
  const c = await findClassOr404(tenantId, id);
  const students = await StudentRecord.find({
    rootAccountId: tenantId,
    status: 'enrolled',
    classLevel: c.classLevel,
    section: c.section,
  })
    .select('firstName middleName lastName admissionNumber rollNumber userId gender')
    .lean();
  students.sort(
    (a, b) =>
      String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true }) ||
      a.firstName.localeCompare(b.firstName)
  );
  return { class: c.toObject(), students };
}

// ——— Subjects ———

async function listSubjects(ctx, classGroupId) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classGroupId);
  const subjects = await ClassSubject.find({ rootAccountId: tenantId, classGroupId: cls._id }).sort({ subject: 1 }).lean();
  const names = await teacherNames(subjects.map((s) => s.teacherId));
  const schedule = await scheduleForClass(tenantId, cls);
  const periodOf = Object.fromEntries((schedule?.periods || []).map((period) => [period.index, period]));
  const slots = await TimetableSlot.find({ rootAccountId: tenantId, classGroupId: cls._id }).select('classSubjectId day periodIndex').lean();
  const meetingsOf = new Map();
  for (const slot of slots) {
    const key = String(slot.classSubjectId);
    const period = periodOf[slot.periodIndex];
    const list = meetingsOf.get(key) || [];
    list.push({
      day: slot.day,
      periodIndex: slot.periodIndex,
      start: period?.start || '',
      end: period?.end || '',
    });
    meetingsOf.set(key, list);
  }
  const courseIds = subjects.map((s) => s.lmsCourseId).filter(Boolean);
  const courses = courseIds.length
    ? await Course.find({ _id: { $in: courseIds } }).select('title catalog.courseCode').setOptions({ skipTenantScope: true }).lean()
    : [];
  const courseOf = Object.fromEntries(courses.map((c) => [String(c._id), c]));
  return subjects.map((s) => {
    const meetings = (meetingsOf.get(String(s._id)) || []).sort((a, b) => a.day - b.day || a.periodIndex - b.periodIndex);
    const course = s.lmsCourseId ? courseOf[String(s.lmsCourseId)] : null;
    return {
      ...s,
      teacherName: s.teacherId ? names[String(s.teacherId)] || '' : '',
      placed: meetings.length,
      meetings,
      lmsCourseTitle: course?.title || '',
      lmsCourseCode: course?.catalog?.courseCode || '',
    };
  });
}

async function resolveLmsCourseId(tenantId, value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const id = oid(value, 'course id');
  const course = await Course.findOne({ _id: id, rootAccountId: tenantId }).select('_id').setOptions({ skipTenantScope: true }).lean();
  if (!course) throw httpError(404, 'Course not found');
  return id;
}

/** A subject's course changed, so the students of the class change courses with it. */
function syncClassCourses(ctx, tenantId, classGroupId) {
  const courses = require('./courseEnrollment.service');
  return courses.safely(courses.syncClass({ tenantId, classGroupId, actorId: ctx.actorId }));
}

/** How many of the class are in its courses. */
async function courseStatus(ctx, classGroupId) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classGroupId);
  return require('./courseEnrollment.service').classStatus({ tenantId, classGroupId: cls._id });
}

/** Enroll everyone in the class who is missing from its courses. */
async function enrollClass(ctx, classGroupId) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classGroupId);
  await require('./courseEnrollment.service').syncClass({ tenantId, classGroupId: cls._id, actorId: ctx.actorId });
  await audit(ctx, 'sis.class', cls._id, 'sis.class.courses_enrolled');
  return courseStatus(ctx, classGroupId);
}

async function createSubject(ctx, classGroupId, body = {}) {
  const tenantId = tenantOf(ctx);
  const c = await findClassOr404(tenantId, classGroupId);
  const teacherId = await assertTeacher(tenantId, body.teacherId);
  if (await ClassSubject.exists({ rootAccountId: tenantId, classGroupId: c._id, subject: String(body.subject || '').trim() })) {
    throw httpError(409, 'This class already has that subject', 'DUPLICATE');
  }
  const lmsCourseId = await resolveLmsCourseId(tenantId, body.lmsCourseId);
  const doc = await ClassSubject.create({
    ...pick(body, ['subject', 'code', 'periodsPerWeek', 'maxPerDay']),
    lmsCourseId: lmsCourseId || null,
    teacherId: teacherId || null,
    classGroupId: c._id,
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  await audit(ctx, 'sis.class_subject', doc._id, 'sis.class_subject.created', { after: doc.toObject() });
  if (doc.lmsCourseId) await syncClassCourses(ctx, tenantId, c._id);
  return doc.toObject();
}

async function updateSubject(ctx, subjectId, body = {}) {
  const tenantId = tenantOf(ctx);
  const doc = await ClassSubject.findOne({ _id: oid(subjectId, 'subject id'), rootAccountId: tenantId });
  if (!doc) throw httpError(404, 'Subject not found');
  const before = doc.toObject();
  doc.set(pick(body, ['subject', 'code', 'periodsPerWeek', 'maxPerDay']));
  if (body.lmsCourseId !== undefined) doc.lmsCourseId = await resolveLmsCourseId(tenantId, body.lmsCourseId);
  const teacherId = await assertTeacher(tenantId, body.teacherId);
  if (teacherId !== undefined && String(teacherId) !== String(doc.teacherId)) {
    // Moving the subject to another teacher moves its periods too, if the new teacher is free.
    const slots = await TimetableSlot.find({ rootAccountId: tenantId, classSubjectId: doc._id }).lean();
    if (teacherId) {
      for (const s of slots) {
        const busy = await TimetableSlot.findOne({
          rootAccountId: tenantId,
          academicYear: s.academicYear,
          teacherId,
          day: s.day,
          periodIndex: s.periodIndex,
          _id: { $ne: s._id },
        }).lean();
        if (busy) throw httpError(409, `The new teacher already teaches on ${DAY_NAMES[s.day]} in period ${s.periodIndex + 1}`, 'TEACHER_CLASH');
      }
    }
    await TimetableSlot.updateMany({ rootAccountId: tenantId, classSubjectId: doc._id }, { $set: { teacherId: teacherId || null } });
    doc.teacherId = teacherId;
  }
  await doc.save();
  await audit(ctx, 'sis.class_subject', doc._id, 'sis.class_subject.updated', { before, after: doc.toObject() });
  if (String(before.lmsCourseId || '') !== String(doc.lmsCourseId || '')) await syncClassCourses(ctx, tenantId, doc.classGroupId);
  return doc.toObject();
}

async function deleteSubject(ctx, subjectId) {
  const tenantId = tenantOf(ctx);
  const doc = await ClassSubject.findOne({ _id: oid(subjectId, 'subject id'), rootAccountId: tenantId });
  if (!doc) throw httpError(404, 'Subject not found');
  const removedSlots = await TimetableSlot.deleteMany({ rootAccountId: tenantId, classSubjectId: doc._id });
  await ClassSubject.deleteOne({ _id: doc._id, rootAccountId: tenantId });
  await audit(ctx, 'sis.class_subject', doc._id, 'sis.class_subject.deleted', { before: doc.toObject(), severity: 'warning', metadata: { removedSlots: removedSlots.deletedCount } });
  if (doc.lmsCourseId) await syncClassCourses(ctx, tenantId, doc.classGroupId);
  return { removed: true, removedSlots: removedSlots.deletedCount };
}

// ——— Bell schedules ———

/** Days a period runs. Empty period.days means every school day in the schedule. */
function periodDays(schedule, period) {
  const schoolDays = Array.isArray(schedule?.days) ? schedule.days : [];
  if (Array.isArray(period?.days) && period.days.length) {
    return period.days.map(Number).filter((day) => schoolDays.includes(day));
  }
  return schoolDays;
}

function periodRunsOnDay(schedule, period, day) {
  if (!schedule || !period) return false;
  return periodDays(schedule, period).includes(Number(day));
}

function validatePeriods(periods, schoolDays) {
  if (periods === undefined) return;
  if (!Array.isArray(periods)) throw httpError(400, 'Periods must be a list');
  const seen = new Set();
  const allowed = Array.isArray(schoolDays) ? schoolDays : null;
  for (const p of periods) {
    if (seen.has(p.index)) throw httpError(400, `Period ${p.index + 1} appears twice`);
    seen.add(p.index);
    if (p.start >= p.end) throw httpError(400, `Period ${p.label || p.index + 1} must end after it starts`);
    if (p.days !== undefined && p.days !== null) {
      if (!Array.isArray(p.days) || p.days.some((d) => !(d >= 1 && d <= 7))) {
        throw httpError(400, `Period ${p.label || p.index + 1} days must be numbers 1 (Monday) to 7 (Sunday)`);
      }
      if (allowed && p.days.length && p.days.some((d) => !allowed.includes(d))) {
        throw httpError(400, `Period ${p.label || p.index + 1} can only use days that are in the school week`);
      }
    }
  }
  const daysOf = (p) => (Array.isArray(p.days) && p.days.length ? p.days : allowed || [1, 2, 3, 4, 5, 6, 7]);
  const sorted = [...periods].sort((a, b) => String(a.start).localeCompare(String(b.start)));
  sorted.forEach((p, i) => {
    const clash = sorted.slice(i + 1).find((q) => q.start < p.end && daysOf(q).some((d) => daysOf(p).includes(d)));
    if (clash) throw httpError(400, `Periods ${p.label || p.index + 1} and ${clash.label || clash.index + 1} overlap`);
  });
}

function normalizePeriods(periods, schoolDays) {
  const days = Array.isArray(schoolDays) ? schoolDays : [];
  return (periods || []).map((period, i) => {
    const next = { ...period, index: period.index ?? i };
    if (!Array.isArray(next.days) || !next.days.length) {
      delete next.days;
      return next;
    }
    const filtered = [...new Set(next.days.map(Number))].filter((day) => days.includes(day)).sort((a, b) => a - b);
    if (!filtered.length || filtered.length === days.length) delete next.days;
    else next.days = filtered;
    return next;
  });
}

async function listBellSchedules(ctx) {
  const tenantId = tenantOf(ctx);
  return BellSchedule.find({ rootAccountId: tenantId }).sort({ isDefault: -1, name: 1 }).lean();
}

async function saveBellSchedule(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  if (body.days !== undefined && (!Array.isArray(body.days) || body.days.some((d) => !(d >= 1 && d <= 7)))) {
    throw httpError(400, 'Days must be numbers 1 (Monday) to 7 (Sunday)');
  }
  if (body.days !== undefined && !body.days.length) throw httpError(400, 'Choose at least one school day');
  let doc;
  if (id) {
    doc = await BellSchedule.findOne({ _id: oid(id, 'schedule id'), rootAccountId: tenantId });
    if (!doc) throw httpError(404, 'Bell schedule not found');
  } else {
    doc = new BellSchedule({ name: body.name || 'School day', rootAccountId: tenantId, accountId: tenantId });
    if (!(await BellSchedule.exists({ rootAccountId: tenantId }))) doc.isDefault = true;
  }
  if (body.name !== undefined) doc.name = body.name;
  if (body.isDefault !== undefined) doc.isDefault = body.isDefault;
  if (body.days !== undefined) doc.days = body.days;
  const schoolDays = Array.isArray(doc.days) ? doc.days : [1, 2, 3, 4, 5, 6];
  if (body.periods !== undefined) {
    validatePeriods(body.periods, schoolDays);
    doc.periods = normalizePeriods(body.periods, schoolDays).sort((a, b) => a.index - b.index);
  }
  await doc.save();
  if (doc.isDefault) await BellSchedule.updateMany({ rootAccountId: tenantId, _id: { $ne: doc._id } }, { $set: { isDefault: false } });

  // Drop timetable cells that no longer exist for this school day shape.
  const schedule = doc.toObject();
  const stale = await TimetableSlot.find({ rootAccountId: tenantId }).select('_id day periodIndex').lean();
  const staleIds = stale
    .filter((slot) => {
      const period = schedule.periods.find((p) => p.index === slot.periodIndex);
      return !periodRunsOnDay(schedule, period, slot.day);
    })
    .map((slot) => slot._id);
  if (staleIds.length) {
    await Substitution.deleteMany({ rootAccountId: tenantId, timetableSlotId: { $in: staleIds } });
    await TimetableSlot.deleteMany({ rootAccountId: tenantId, _id: { $in: staleIds } });
  }

  await audit(ctx, 'sis.bell_schedule', doc._id, id ? 'sis.bell_schedule.updated' : 'sis.bell_schedule.created', {
    after: doc.toObject(),
    metadata: { clearedSlots: staleIds.length },
  });
  return doc.toObject();
}

async function scheduleForClass(tenantId, cls) {
  if (cls.bellScheduleId) {
    const own = await BellSchedule.findOne({ _id: cls.bellScheduleId, rootAccountId: tenantId }).lean();
    if (own) return own;
  }
  return BellSchedule.findOne({ rootAccountId: tenantId, isDefault: true }).lean();
}

// ——— Timetable ———

async function slotsWithNames(tenantId, filter) {
  const slots = await TimetableSlot.find({ rootAccountId: tenantId, ...filter }).lean();
  const [subjects, classes, names] = await Promise.all([
    ClassSubject.find({ rootAccountId: tenantId, _id: { $in: slots.map((s) => s.classSubjectId) } }).select('subject code').lean(),
    ClassGroup.find({ rootAccountId: tenantId, _id: { $in: slots.map((s) => s.classGroupId) } }).select('classLevel section').lean(),
    teacherNames(slots.map((s) => s.teacherId)),
  ]);
  const subjectOf = Object.fromEntries(subjects.map((s) => [String(s._id), s]));
  const classOf = Object.fromEntries(classes.map((c) => [String(c._id), c.section ? `${c.classLevel}-${c.section}` : c.classLevel]));
  return slots.map((s) => ({
    ...s,
    subject: subjectOf[String(s.classSubjectId)]?.subject || '',
    classLabel: classOf[String(s.classGroupId)] || '',
    teacherName: s.teacherId ? names[String(s.teacherId)] || '' : '',
  }));
}

async function classTimetable(ctx, classGroupId) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classGroupId);
  const [schedule, slots] = await Promise.all([
    scheduleForClass(tenantId, cls),
    slotsWithNames(tenantId, { academicYear: cls.academicYear, classGroupId: cls._id }),
  ]);
  return { class: cls.toObject(), schedule, slots };
}

async function teacherTimetable(ctx, teacherId, academicYear) {
  const tenantId = tenantOf(ctx);
  const tid = oid(teacherId, 'teacher id');
  const filter = { teacherId: tid };
  if (academicYear) filter.academicYear = String(academicYear);
  const [slots, schedule] = await Promise.all([
    slotsWithNames(tenantId, filter),
    BellSchedule.findOne({ rootAccountId: tenantId, isDefault: true }).lean(),
  ]);
  return { schedule, slots };
}

/** Put a subject in a class's day and period, checking the teacher and room are free. */
async function setSlot(ctx, classGroupId, body = {}) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classGroupId);
  const day = Number(body.day);
  const periodIndex = Number(body.periodIndex);
  const schedule = await scheduleForClass(tenantId, cls);
  if (!schedule) throw httpError(400, 'Set up the bell schedule (periods and days) first', 'NO_SCHEDULE');
  const period = schedule.periods.find((p) => p.index === periodIndex);
  if (!schedule.days.includes(day) || !period) throw httpError(400, 'That day or period is not in the bell schedule');
  if (!periodRunsOnDay(schedule, period, day)) throw httpError(400, 'That period does not run on that day');
  if (period.isBreak) throw httpError(400, 'That period is a break');
  const subject = await ClassSubject.findOne({ _id: oid(body.classSubjectId, 'subject id'), rootAccountId: tenantId, classGroupId: cls._id }).lean();
  if (!subject) throw httpError(404, 'Subject not found for this class');
  const room = body.room !== undefined ? String(body.room || '').trim() : cls.room || '';

  const current = await TimetableSlot.findOne({ rootAccountId: tenantId, academicYear: cls.academicYear, classGroupId: cls._id, day, periodIndex });
  if (subject.teacherId) {
    const busy = await TimetableSlot.findOne({
      rootAccountId: tenantId,
      academicYear: cls.academicYear,
      teacherId: subject.teacherId,
      day,
      periodIndex,
      ...(current ? { _id: { $ne: current._id } } : {}),
    }).lean();
    if (busy) {
      const other = await ClassGroup.findById(busy.classGroupId).select('classLevel section').lean();
      throw httpError(409, `The teacher already teaches class ${other ? `${other.classLevel}${other.section ? `-${other.section}` : ''}` : ''} then`, 'TEACHER_CLASH');
    }
  }
  if (room) {
    const roomBusy = await TimetableSlot.findOne({
      rootAccountId: tenantId,
      academicYear: cls.academicYear,
      room,
      day,
      periodIndex,
      ...(current ? { _id: { $ne: current._id } } : {}),
    }).lean();
    if (roomBusy) throw httpError(409, `Room ${room} is already in use then`, 'ROOM_CLASH');
  }

  let doc;
  if (current) {
    current.set({ classSubjectId: subject._id, teacherId: subject.teacherId || null, room, locked: Boolean(body.locked ?? current.locked) });
    doc = await current.save();
  } else {
    doc = await TimetableSlot.create({
      academicYear: cls.academicYear,
      classGroupId: cls._id,
      day,
      periodIndex,
      classSubjectId: subject._id,
      teacherId: subject.teacherId || null,
      room,
      locked: Boolean(body.locked),
      rootAccountId: tenantId,
      accountId: tenantId,
    });
  }
  return doc.toObject();
}

async function clearSlot(ctx, classGroupId, { day, periodIndex } = {}) {
  const tenantId = tenantOf(ctx);
  const cls = await findClassOr404(tenantId, classGroupId);
  await TimetableSlot.deleteOne({ rootAccountId: tenantId, academicYear: cls.academicYear, classGroupId: cls._id, day: Number(day), periodIndex: Number(periodIndex) });
  return { cleared: true };
}

/**
 * Fill timetables for the chosen classes. Locked slots and other classes' slots stay put
 * and count as busy. Each subject gets its periods a week, spread across days, never more
 * than its maxPerDay on one day, and never with its teacher in two places.
 */
async function generateTimetable(ctx, { academicYear, classGroupIds } = {}) {
  const tenantId = tenantOf(ctx);
  if (!academicYear) throw httpError(400, 'Academic year is required');
  const classFilter = { rootAccountId: tenantId, academicYear: String(academicYear), active: true };
  if (Array.isArray(classGroupIds) && classGroupIds.length) classFilter._id = { $in: classGroupIds.map((id) => oid(id, 'class id')) };
  const classes = await ClassGroup.find(classFilter).lean();
  if (!classes.length) throw httpError(400, 'No classes to schedule');
  const classIds = classes.map((c) => c._id);

  await TimetableSlot.deleteMany({ rootAccountId: tenantId, academicYear: String(academicYear), classGroupId: { $in: classIds }, locked: { $ne: true } });
  const existing = await TimetableSlot.find({ rootAccountId: tenantId, academicYear: String(academicYear) }).lean();
  const teacherBusy = new Set(existing.filter((s) => s.teacherId).map((s) => `${s.teacherId}|${s.day}|${s.periodIndex}`));
  const classBusy = new Set(existing.map((s) => `${s.classGroupId}|${s.day}|${s.periodIndex}`));
  const subjectDay = new Map();
  for (const s of existing) {
    const k = `${s.classSubjectId}|${s.day}`;
    subjectDay.set(k, (subjectDay.get(k) || 0) + 1);
  }
  const lockedCount = new Map();
  for (const s of existing) lockedCount.set(String(s.classSubjectId), (lockedCount.get(String(s.classSubjectId)) || 0) + 1);

  const subjects = await ClassSubject.find({ rootAccountId: tenantId, classGroupId: { $in: classIds } }).lean();
  const teacherLoad = new Map();
  for (const s of subjects) if (s.teacherId) teacherLoad.set(String(s.teacherId), (teacherLoad.get(String(s.teacherId)) || 0) + s.periodsPerWeek);

  const demands = [];
  const scheduleOf = new Map();
  for (const c of classes) scheduleOf.set(String(c._id), await scheduleForClass(tenantId, c));
  for (const s of subjects) {
    const need = Math.max(0, (s.periodsPerWeek || 0) - (lockedCount.get(String(s._id)) || 0));
    for (let i = 0; i < need; i += 1) demands.push(s);
  }
  // Busiest teachers first: they have the fewest free periods.
  demands.sort((a, b) => (teacherLoad.get(String(b.teacherId)) || 0) - (teacherLoad.get(String(a.teacherId)) || 0) || String(a._id).localeCompare(String(b._id)));

  const placed = [];
  const unplaced = new Map();
  for (const s of demands) {
    const cls = classes.find((c) => String(c._id) === String(s.classGroupId));
    const schedule = scheduleOf.get(String(cls._id));
    if (!schedule) {
      unplaced.set(String(s._id), (unplaced.get(String(s._id)) || 0) + 1);
      continue;
    }
    const days = [...schedule.days].sort(
      (a, b) => (subjectDay.get(`${s._id}|${a}`) || 0) - (subjectDay.get(`${s._id}|${b}`) || 0) || a - b
    );
    let spot = null;
    for (const day of days) {
      if ((subjectDay.get(`${s._id}|${day}`) || 0) >= (s.maxPerDay || 2)) continue;
      const teaching = schedule.periods.filter((p) => !p.isBreak && periodRunsOnDay(schedule, p, day)).map((p) => p.index);
      for (const p of teaching) {
        if (classBusy.has(`${cls._id}|${day}|${p}`)) continue;
        if (s.teacherId && teacherBusy.has(`${s.teacherId}|${day}|${p}`)) continue;
        spot = { day, periodIndex: p };
        break;
      }
      if (spot) break;
    }
    if (!spot) {
      unplaced.set(String(s._id), (unplaced.get(String(s._id)) || 0) + 1);
      continue;
    }
    classBusy.add(`${cls._id}|${spot.day}|${spot.periodIndex}`);
    if (s.teacherId) teacherBusy.add(`${s.teacherId}|${spot.day}|${spot.periodIndex}`);
    subjectDay.set(`${s._id}|${spot.day}`, (subjectDay.get(`${s._id}|${spot.day}`) || 0) + 1);
    placed.push({
      academicYear: String(academicYear),
      classGroupId: cls._id,
      day: spot.day,
      periodIndex: spot.periodIndex,
      classSubjectId: s._id,
      teacherId: s.teacherId || null,
      room: '',
      rootAccountId: tenantId,
      accountId: tenantId,
    });
  }
  if (placed.length) await TimetableSlot.insertMany(placed);

  const subjectName = Object.fromEntries(subjects.map((s) => [String(s._id), s]));
  const problems = [...unplaced.entries()].map(([id, n]) => {
    const s = subjectName[id];
    const c = classes.find((x) => String(x._id) === String(s.classGroupId));
    return { classLabel: c.section ? `${c.classLevel}-${c.section}` : c.classLevel, subject: s.subject, periodsNotPlaced: n };
  });
  await audit(ctx, 'sis.timetable', String(academicYear), 'sis.timetable.generated', {
    after: { classes: classes.length, placed: placed.length, notPlaced: problems.length },
  });
  return { classes: classes.length, placed: placed.length, unplaced: problems };
}

// ——— Substitutions ———

function dayStart(dateStr) {
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw httpError(400, 'Invalid date');
  return d;
}

function isoDay(date) {
  const js = date.getUTCDay();
  return js === 0 ? 7 : js;
}

/** Everything that needs cover on a date because a teacher is away. */
async function coverNeeded(ctx, { date, absentTeacherIds = [] } = {}) {
  const tenantId = tenantOf(ctx);
  const d = dayStart(date);
  const day = isoDay(d);
  const ids = (Array.isArray(absentTeacherIds) ? absentTeacherIds : String(absentTeacherIds).split(',')).filter(Boolean).map((t) => oid(t, 'teacher id'));
  const slots = ids.length ? await slotsWithNames(tenantId, { day, teacherId: { $in: ids } }) : [];
  const subs = await Substitution.find({ rootAccountId: tenantId, date: d }).lean();
  const subOf = Object.fromEntries(subs.map((s) => [String(s.timetableSlotId), s]));
  const names = await teacherNames(subs.map((s) => s.substituteTeacherId));
  return {
    date: d,
    day,
    slots: slots
      .sort((a, b) => a.periodIndex - b.periodIndex)
      .map((s) => ({
        ...s,
        substitution: subOf[String(s._id)] ? { ...subOf[String(s._id)], substituteName: names[String(subOf[String(s._id)].substituteTeacherId)] || '' } : null,
      })),
  };
}

/** Teachers free in that period on that date: no class and no cover already. Fewest periods that day first. */
async function freeTeachers(ctx, { date, periodIndex } = {}) {
  const tenantId = tenantOf(ctx);
  const d = dayStart(date);
  const day = isoDay(d);
  const p = Number(periodIndex);
  const teachers = await User.find({ rootAccountId: tenantId, role: { $in: ['teacher'] }, accountStatus: { $ne: 'suspended' } })
    .select('firstName lastName')
    .lean();
  const busy = await TimetableSlot.find({ rootAccountId: tenantId, day, periodIndex: p }).distinct('teacherId');
  const covering = await Substitution.find({ rootAccountId: tenantId, date: d, periodIndex: p }).distinct('substituteTeacherId');
  const loads = await TimetableSlot.aggregate([
    { $match: { rootAccountId: tenantId, day } },
    { $group: { _id: '$teacherId', n: { $sum: 1 } } },
  ]);
  const loadOf = Object.fromEntries(loads.map((l) => [String(l._id), l.n]));
  const blocked = new Set([...busy, ...covering].map(String));
  return teachers
    .filter((t) => !blocked.has(String(t._id)))
    .map((t) => ({ _id: t._id, name: [t.firstName, t.lastName].filter(Boolean).join(' '), periodsThatDay: loadOf[String(t._id)] || 0 }))
    .sort((a, b) => a.periodsThatDay - b.periodsThatDay || a.name.localeCompare(b.name));
}

async function assignSubstitute(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const d = dayStart(body.date);
  const slot = await TimetableSlot.findOne({ _id: oid(body.timetableSlotId, 'slot id'), rootAccountId: tenantId }).lean();
  if (!slot) throw httpError(404, 'Timetable period not found');
  if (slot.day !== isoDay(d)) throw httpError(400, 'That period is not on this date’s weekday');
  const subId = await assertTeacher(tenantId, body.substituteTeacherId);
  if (!subId) throw httpError(400, 'Choose a substitute teacher');
  if (String(subId) === String(slot.teacherId)) throw httpError(400, 'The substitute is the same teacher');
  const busy = await TimetableSlot.exists({ rootAccountId: tenantId, academicYear: slot.academicYear, teacherId: subId, day: slot.day, periodIndex: slot.periodIndex });
  if (busy) throw httpError(409, 'That teacher has their own class then', 'TEACHER_CLASH');
  const already = await Substitution.exists({ rootAccountId: tenantId, date: d, substituteTeacherId: subId, periodIndex: slot.periodIndex });
  if (already) throw httpError(409, 'That teacher is already covering another class then', 'TEACHER_CLASH');
  const doc = await Substitution.findOneAndUpdate(
    { rootAccountId: tenantId, date: d, timetableSlotId: slot._id },
    {
      $set: {
        classGroupId: slot.classGroupId,
        periodIndex: slot.periodIndex,
        originalTeacherId: slot.teacherId,
        substituteTeacherId: subId,
        reason: String(body.reason || '').slice(0, 300),
        createdBy: ctx.actorId,
        accountId: tenantId,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true }
  );
  await audit(ctx, 'sis.substitution', doc._id, 'sis.substitution.assigned', { after: doc.toObject() });
  return doc.toObject();
}

async function removeSubstitute(ctx, id) {
  const tenantId = tenantOf(ctx);
  const doc = await Substitution.findOne({ _id: oid(id, 'substitution id'), rootAccountId: tenantId });
  if (!doc) throw httpError(404, 'Substitution not found');
  await Substitution.deleteOne({ _id: doc._id, rootAccountId: tenantId });
  await audit(ctx, 'sis.substitution', doc._id, 'sis.substitution.removed', { before: doc.toObject() });
  return { removed: true };
}

/** The class timetable for the signed-in student, matched on class and section. */
async function studentTimetable(ctx) {
  const tenantId = tenantOf(ctx);
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, userId: oid(ctx.actorId, 'student') }).lean();
  if (!student) return { schedule: null, slots: [] };
  const cls = await require('./courseEnrollment.service').classFor(tenantId, student);
  if (!cls) return { schedule: null, slots: [] };
  const view = await classTimetable(ctx, cls._id);
  return { schedule: view.schedule, slots: view.slots };
}

/** A teacher's own week plus any cover they have on a date. Students get their class week. */
async function myTimetable(ctx, { date } = {}) {
  if (ctx.role === 'student') {
    const view = await studentTimetable(ctx);
    return { ...view, cover: [] };
  }
  const tenantId = tenantOf(ctx);
  const coverOn = async (day) => {
    const subs = await Substitution.find({ rootAccountId: tenantId, date: dayStart(day), substituteTeacherId: ctx.actorId }).lean();
    if (!subs.length) return [];
    const slots = await slotsWithNames(tenantId, { _id: { $in: subs.map((s) => s.timetableSlotId) } });
    return slots.map((s) => ({ ...s, reason: subs.find((x) => String(x.timetableSlotId) === String(s._id))?.reason || '' }));
  };
  const [week, cover] = await Promise.all([teacherTimetable(ctx, ctx.actorId), date ? coverOn(date) : []]);
  return { ...week, cover };
}

module.exports = {
  DAY_NAMES,
  periodDays,
  periodRunsOnDay,
  listTeachers,
  listClasses,
  listClassLevels,
  listUnplacedClasses,
  createClass,
  createClassesBulk,
  updateClass,
  deleteClass,
  classRoster,
  courseStatus,
  enrollClass,
  listSubjects,
  createSubject,
  updateSubject,
  deleteSubject,
  listBellSchedules,
  saveBellSchedule,
  classTimetable,
  teacherTimetable,
  studentTimetable,
  setSlot,
  clearSlot,
  generateTimetable,
  coverNeeded,
  freeTeachers,
  assignSubstitute,
  removeSubstitute,
  myTimetable,
};
