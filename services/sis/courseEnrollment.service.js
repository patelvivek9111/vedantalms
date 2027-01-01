/**
 * Puts students in the courses their school record says they take.
 *
 * School: a student takes the courses linked to the subjects of their class.
 * College: a student takes the courses the Office approved for the term.
 *
 * Every enrollment made here carries a `placement`, and only those are ever ended here. A course a
 * student joined another way is left alone, and so is one staff took them off by hand.
 */
const mongoose = require('mongoose');
const Course = require('../../models/course.model');
const CourseSection = require('../../models/courseSection.model');
const Enrollment = require('../../models/enrollment.model');
const AcademicTerm = require('../../models/academicTerm.model');
const AdmissionCycle = require('../../models/sis/admissionCycle.model');
const AdmissionApplication = require('../../models/sis/admissionApplication.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const CourseRegistration = require('../../models/sis/courseRegistration.model');
const PromotionRecord = require('../../models/sis/promotionRecord.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const { activateEnrollment, deactivateEnrollment, concludeEnrollment } = require('../registrar/enrollmentWrite.service');
const { claimSeat, leaveWaitlist, promoteNext } = require('../courseJoin.service');
const { LEFT_REASON } = require('./schoolAccess.service');

/** Why an enrollment ended. Anything else on an ended enrollment means a person did it. */
const REASONS = { class: 'Class changed', choice: 'Course choice changed', year: 'Moved on at year end' };
const OURS = new Set([...Object.values(REASONS), LEFT_REASON]);
const YEAR = /^20\d{2}-\d{2}$/;
const AT_ONCE = 5;

const id = (v) => String(v?._id || v || '');
const sectionOf = (v) => String(v || '').trim().toUpperCase();

/** Indian school years start in April: 2026-27 runs April 2026 to March 2027. */
function schoolYear(d = new Date()) {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

function yearAfter(year) {
  const y = Number(String(year).slice(0, 4)) + 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

async function inBatches(rows, work) {
  for (let i = 0; i < rows.length; i += AT_ONCE) await Promise.all(rows.slice(i, i + AT_ONCE).map(work));
}

// ——— Which class a student is in ———

/** The school year the student's class belongs to. Class 9-A exists in every year, and its courses differ. */
async function classYearOf(tenantId, student) {
  if (student.classYear) return student.classYear;
  const now = schoolYear();
  const [moved, joined] = await Promise.all([
    PromotionRecord.findOne({ rootAccountId: tenantId, studentId: student._id }).sort({ academicYear: -1 }).select('academicYear').lean(),
    AdmissionApplication.findOne({ rootAccountId: tenantId, studentRecordId: student._id }).select('cycleId').lean(),
  ]);
  const cycle = joined && (await AdmissionCycle.findOne({ rootAccountId: tenantId, _id: joined.cycleId }).select('name academicYear').lean());
  const intake = cycle ? require('./admissions.service').yearOf(cycle) : '';
  return [now, moved ? yearAfter(moved.academicYear) : '', intake].filter((y) => YEAR.test(y)).sort().pop();
}

async function classOf(tenantId, student, year) {
  if (!student.classLevel) return null;
  const rows = await ClassGroup.find({ rootAccountId: tenantId, classLevel: student.classLevel, section: sectionOf(student.section), active: { $ne: false } }).lean();
  // Some schools name their years another way ("2026"). Those have no year to compare, so the latest is the class.
  return rows.find((c) => c.academicYear === year) || rows.filter((c) => !YEAR.test(c.academicYear)).sort((a, b) => b.academicYear.localeCompare(a.academicYear))[0] || null;
}

/**
 * The class a student is in now. Next year's classes are set up before year end under the same
 * names, so the newest class with this name can be one the student has not reached.
 */
async function classFor(tenantId, student) {
  if (!student.classLevel) return null;
  const year = await classYearOf(tenantId, student);
  const cls = await classOf(tenantId, student, year);
  if (cls) return cls;
  const rows = await ClassGroup.find({ rootAccountId: tenantId, classLevel: student.classLevel, section: sectionOf(student.section), active: { $ne: false } }).sort({ academicYear: -1 }).lean();
  // A school that has only set up a coming year still has a class to show: the nearest one.
  return rows.find((c) => c.academicYear <= year) || rows.at(-1) || null;
}

/** The year a class typed on a record belongs to: this year, or next year for a student already moved up. */
async function yearForNewClass(tenantId, student) {
  return [schoolYear(), await classYearOf(tenantId, student)].sort().pop();
}

// ——— One enrollment ———

const isOn = (row) => row && ['active', 'invited'].includes(row.status);

/** Staff ended this same placement by hand, for example for a subject the student is excused from. */
function endedByStaff(row, placement) {
  if (!row || isOn(row) || row.placement?.kind !== placement.kind || id(row.placement.refId) !== id(placement.refId)) return false;
  return !OURS.has(row.statusHistory?.at(-1)?.reason);
}

async function place({ course, userId, actorId, placement, row, sectionId }) {
  if (!isOn(row)) {
    await activateEnrollment({ course, studentId: userId, actorId, source: 'registrar' });
    await leaveWaitlist(course._id, userId);
    await Course.updateOne({ _id: course._id }, { $pull: { enrollmentRequests: { student: userId, status: 'pending' } } });
  }
  await Enrollment.updateOne(
    { rootAccountId: course.rootAccountId, lmsCourseId: course._id, studentId: userId },
    { $set: { placement, completedAt: null, ...(sectionId ? { sectionId } : {}) } }
  );
}

/** `finished` keeps the student on the old roster as completed, so last year's work and grades stay readable. */
async function unplace(row, { actorId, reason, finished }) {
  const course = await Course.findOne({ _id: row.lmsCourseId, rootAccountId: row.rootAccountId });
  if (!course) return;
  if (finished) {
    await concludeEnrollment({ course, studentId: row.studentId, actorId, reason });
    return;
  }
  await deactivateEnrollment({ course, studentId: row.studentId, actorId, reason });
  await promoteNext(course._id, actorId);
}

const liveCourses = (tenantId, ids) => Course.find({ rootAccountId: tenantId, _id: { $in: ids }, operationalStatus: { $ne: 'archived' } });

// ——— School: courses of the class ———

async function syncClassCourses(tenantId, student, actorId) {
  const placed = await Enrollment.find({ rootAccountId: tenantId, studentId: student.userId, 'placement.kind': 'class', status: { $in: ['active', 'invited'] } }).lean();
  const enrolled = student.status === 'enrolled';
  const year = await classYearOf(tenantId, student);
  const cls = enrolled ? await classOf(tenantId, student, year) : null;
  const subjects = cls ? await ClassSubject.find({ rootAccountId: tenantId, classGroupId: cls._id, lmsCourseId: { $ne: null } }).select('lmsCourseId').lean() : [];
  const courses = await liveCourses(tenantId, subjects.map((s) => s.lmsCourseId));
  const wanted = new Set(courses.map(id));
  const rows = new Map((await Enrollment.find({ rootAccountId: tenantId, studentId: student.userId, lmsCourseId: { $in: courses.map((c) => c._id) } }).lean()).map((r) => [id(r.lmsCourseId), r]));

  for (const course of courses) {
    const row = rows.get(id(course));
    const placement = { kind: 'class', refId: cls._id, year: cls.academicYear };
    if (endedByStaff(row, placement)) continue;
    if (isOn(row) && (row.placement?.kind === 'choice' || id(row.placement?.refId) === id(cls))) continue;
    await place({ course, userId: student.userId, actorId, placement, row });
  }
  for (const row of placed) {
    if (wanted.has(id(row.lmsCourseId))) continue;
    const finished = !enrolled || String(row.placement.year) < year;
    await unplace(row, { actorId, reason: finished ? REASONS.year : REASONS.class, finished });
  }
}

// ——— College: approved course choices ———

const limitOf = (section, course) => section.maxEnrollment || course.catalog?.maxStudents || 0;

/** Sections of these courses that students can be put in this term, with the course each one uses. */
async function openSections(tenantId, termId, offeringIds) {
  const sections = await CourseSection.find({ rootAccountId: tenantId, academicTermId: termId, offeringId: { $in: offeringIds }, status: { $in: ['planned', 'published'] }, lmsCourseId: { $ne: null } }).lean();
  const courses = new Map((await liveCourses(tenantId, sections.map((s) => s.lmsCourseId))).map((c) => [id(c), c]));
  return sections.filter((s) => courses.has(id(s.lmsCourseId))).map((section) => ({ section, course: courses.get(id(section.lmsCourseId)) }));
}

/** The number of students in a section. Sections that share one course are told apart by their enrollments. */
async function sizeOf(option, options) {
  const shared = options.some((o) => o !== option && id(o.course) === id(option.course)) || option.section.crossListGroupId;
  if (!shared) return { n: (option.course.students || []).length, shared: false };
  return { n: await Enrollment.countDocuments({ rootAccountId: option.course.rootAccountId, sectionId: option.section._id, status: 'active' }), shared: true };
}

async function placeChoice(tenantId, { choice, reg, student, options, actorId }) {
  const placement = { kind: 'choice', refId: reg._id, courseCode: choice.courseCode };
  const rows = await Enrollment.find({ rootAccountId: tenantId, studentId: student.userId, lmsCourseId: { $in: options.map((o) => o.course._id) } }).lean();
  const on = rows.find(isOn);
  if (on) {
    if (id(on.placement?.refId) !== id(reg)) await Enrollment.updateOne({ rootAccountId: tenantId, _id: on._id }, { $set: { placement } });
    return;
  }
  if (rows.some((r) => endedByStaff(r, placement))) return;
  const sized = [];
  for (const option of options) sized.push({ ...option, ...(await sizeOf(option, options)) });
  for (const { section, course, n, shared } of sized.sort((a, b) => a.n - b.n)) {
    const limit = limitOf(section, course);
    if (limit && n >= limit) continue;
    // Claiming the place in one step keeps two approvals from sharing the last one.
    if (!shared && limit && !(await claimSeat(course._id, student.userId, limit)) && !(await Course.exists({ _id: course._id, students: student.userId }))) continue;
    await place({ course, userId: student.userId, actorId, placement, row: rows.find((r) => id(r.lmsCourseId) === id(course)), sectionId: section._id });
    return;
  }
}

async function syncChoice(tenantId, reg, student, actorId) {
  if (reg.status !== 'approved' || student.status !== 'enrolled' || !student.userId) return;
  const choices = reg.courses.filter((c) => c.status === 'registered');
  const codes = new Set(choices.map((c) => c.courseCode));
  const placed = await Enrollment.find({ rootAccountId: tenantId, studentId: student.userId, 'placement.kind': 'choice', 'placement.refId': reg._id, status: { $in: ['active', 'invited'] } }).lean();
  for (const row of placed) if (!codes.has(row.placement.courseCode)) await unplace(row, { actorId, reason: REASONS.choice });
  const options = await openSections(tenantId, reg.termId, choices.map((c) => c.offeringId));
  for (const choice of choices) {
    const mine = options.filter((o) => id(o.section.offeringId) === id(choice.offeringId));
    if (mine.length) await placeChoice(tenantId, { choice, reg, student, options: mine, actorId });
  }
}

// ——— What the rest of the app calls ———

/** Bring one student's courses in line with their class and approved choices. */
async function syncStudent({ tenantId, studentId, actorId = null }) {
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: studentId }).select('userId status classLevel section classYear').lean();
  // Leaving the school ends every course at once, in schoolAccess.
  if (!student?.userId || !['enrolled', 'alumni'].includes(student.status)) return;
  await syncClassCourses(tenantId, student, actorId);
  const regs = await CourseRegistration.find({ rootAccountId: tenantId, studentId: student._id, status: 'approved' }).lean();
  if (!regs.length) return;
  const open = await AcademicTerm.distinct('_id', { rootAccountId: tenantId, _id: { $in: regs.map((r) => r.termId) }, status: { $nin: ['closed', 'archived'] } });
  const current = new Set(open.map(id));
  for (const reg of regs) if (current.has(id(reg.termId))) await syncChoice(tenantId, reg, student, actorId);
}

async function syncStudents({ tenantId, studentIds, actorId = null }) {
  await inBatches(studentIds, (studentId) => safely(syncStudent({ tenantId, studentId, actorId })));
}

async function syncRegistration({ tenantId, registrationId, actorId = null }) {
  const reg = await CourseRegistration.findOne({ rootAccountId: tenantId, _id: registrationId }).lean();
  const student = reg && (await StudentRecord.findOne({ rootAccountId: tenantId, _id: reg.studentId }).select('userId status').lean());
  if (student) await syncChoice(tenantId, reg, student, actorId);
}

/** Students whose class is this one, in this one's year. */
async function studentsIn(tenantId, cls) {
  const rows = await StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled', classLevel: cls.classLevel, section: sectionOf(cls.section) })
    .select('userId status classLevel section classYear')
    .lean();
  if (!YEAR.test(cls.academicYear)) return rows;
  const years = await Promise.all(rows.map((s) => classYearOf(tenantId, s)));
  return rows.filter((_, i) => years[i] === cls.academicYear);
}

async function syncClass({ tenantId, classGroupId, actorId = null }) {
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, _id: classGroupId }).lean();
  if (!cls) return;
  const students = (await studentsIn(tenantId, cls)).filter((s) => s.userId);
  await inBatches(students, (s) => syncClassCourses(tenantId, s, actorId));
}

/** A section was opened, linked to a course or made bigger, so approved students may now fit. */
async function syncSection({ tenantId, sectionId, actorId = null }) {
  const section = await CourseSection.findOne({ rootAccountId: tenantId, _id: sectionId }).lean();
  if (!section?.lmsCourseId || !['planned', 'published'].includes(section.status)) return;
  const regs = await CourseRegistration.find({ rootAccountId: tenantId, termId: section.academicTermId, status: 'approved', courses: { $elemMatch: { offeringId: section.offeringId, status: 'registered' } } })
    .sort({ approvedAt: 1 })
    .lean();
  const students = new Map((await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: regs.map((r) => r.studentId) } }).select('userId status').lean()).map((s) => [id(s), s]));
  // One at a time, so whoever was approved first gets the first place.
  for (const reg of regs) if (students.has(id(reg.studentId))) await syncChoice(tenantId, reg, students.get(id(reg.studentId)), actorId);
}

/** The login on a record was changed or removed: the old one gives up the places this record gave it. */
async function releaseLogin({ tenantId, userId, actorId = null }) {
  const rows = await Enrollment.find({ rootAccountId: tenantId, studentId: userId, 'placement.kind': { $in: ['class', 'choice'] }, status: { $in: ['active', 'invited'] } }).lean();
  for (const row of rows) await unplace(row, { actorId, reason: REASONS[row.placement.kind] });
}

/** Saving a record must not fail because a course could not be updated. The Office screens show who is missing. */
async function safely(work) {
  try {
    await work;
  } catch (err) {
    console.error('Course enrollment sync failed:', err.message);
  }
}

/** How many of a class are in its courses, and who is not. */
async function classStatus({ tenantId, classGroupId }) {
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, _id: classGroupId }).lean();
  if (!cls) return null;
  const [students, subjects] = await Promise.all([studentsIn(tenantId, cls), ClassSubject.find({ rootAccountId: tenantId, classGroupId: cls._id, lmsCourseId: { $ne: null } }).select('lmsCourseId').lean()]);
  const courses = (await liveCourses(tenantId, subjects.map((s) => s.lmsCourseId)).select('_id').lean()).map((c) => c._id);
  const logins = students.filter((s) => s.userId);
  const rows = await Enrollment.find({ rootAccountId: tenantId, lmsCourseId: { $in: courses }, studentId: { $in: logins.map((s) => s.userId) } }).select('studentId lmsCourseId status placement statusHistory').lean();
  const settled = new Map();
  for (const r of rows) {
    if (isOn(r) || r.status === 'completed' || endedByStaff(r, { kind: 'class', refId: cls._id })) settled.set(id(r.studentId), (settled.get(id(r.studentId)) || 0) + 1);
  }
  return {
    courses: courses.length,
    students: students.length,
    noLogin: students.length - logins.length,
    missing: courses.length ? logins.filter((s) => (settled.get(id(s.userId)) || 0) < courses.length).length : 0,
  };
}

/** For each approved registration, the courses the student is not in yet, and why. */
async function choiceGaps({ tenantId, termId, regs, students }) {
  const approved = regs.filter((r) => r.status === 'approved');
  const out = new Map(approved.map((r) => [id(r), []]));
  if (!approved.length) return out;
  // Nobody is still waiting for a course of a term that is over.
  if (await AcademicTerm.exists({ rootAccountId: tenantId, _id: termId, status: { $in: ['closed', 'archived'] } })) return out;
  const live = (r) => r.courses.filter((c) => c.status === 'registered');
  const [options, rows] = await Promise.all([
    openSections(tenantId, termId, [...new Set(approved.flatMap((r) => live(r).map((c) => id(c.offeringId))))].map((x) => new mongoose.Types.ObjectId(x))),
    Enrollment.find({ rootAccountId: tenantId, 'placement.kind': 'choice', 'placement.refId': { $in: approved.map((r) => r._id) } }).select('status placement').lean(),
  ]);
  const statusOf = new Map();
  for (const r of rows) {
    const key = `${id(r.placement.refId)}|${r.placement.courseCode}`;
    if (!['active', 'invited', 'completed'].includes(statusOf.get(key))) statusOf.set(key, r.status);
  }
  const offered = new Set(options.map((o) => id(o.section.offeringId)));
  for (const reg of approved) {
    const student = students.get(id(reg.studentId));
    // Someone who has left is not waiting for a course.
    if (student?.status !== 'enrolled') continue;
    for (const c of live(reg)) {
      const status = statusOf.get(`${id(reg)}|${c.courseCode}`);
      if (['active', 'invited', 'completed'].includes(status)) continue;
      const reason = !student.userId ? 'no_login' : status ? 'removed' : offered.has(id(c.offeringId)) ? 'full' : 'no_section';
      out.get(id(reg)).push({ courseCode: c.courseCode, reason });
    }
  }
  return out;
}

module.exports = { REASONS, schoolYear, classFor, yearForNewClass, syncStudent, syncStudents, syncRegistration, syncClass, syncSection, releaseLogin, safely, classStatus, choiceGaps };
