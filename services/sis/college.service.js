/**
 * College academics (NEP 2020 / UGC CCFUP and CBCS): the course catalog with course types,
 * programme structures, course registration with its rules, and the degree audit.
 */
const mongoose = require('mongoose');
const CourseOffering = require('../../models/courseOffering.model');
const Program = require('../../models/program.model');
const AcademicTerm = require('../../models/academicTerm.model');
const ProgramStructure = require('../../models/sis/programStructure.model');
const CourseRegistration = require('../../models/sis/courseRegistration.model');
const CourseResult = require('../../models/sis/courseResult.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');
const courseEnrollment = require('./courseEnrollment.service');

const CATEGORIES = ['major', 'minor', 'mdc', 'aec', 'sec', 'vac', 'internship', 'research', 'core', 'dse', 'ge', 'aecc', 'other'];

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

const isOffice = (ctx) => ['admin', 'registrar'].includes(permissionRole(ctx.user));
const round2 = (n) => Math.round(n * 100) / 100;

function audit(ctx, tenantId, entityType, entityId, action, extra = {}) {
  return recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId, ...extra });
}

// ——— Catalog ———

const COURSE_FIELDS = 'courseCode title credits category ltp semester internalMax externalMax prerequisites isActive level';

async function catalog(ctx, { category, semester, q, includeInactive } = {}) {
  const tenantId = tenantOf(ctx);
  const f = { rootAccountId: tenantId };
  if (!includeInactive) f.isActive = true;
  if (category) f.category = String(category);
  if (semester !== undefined && semester !== '') f.semester = { $in: [Number(semester), 0] };
  if (q) {
    const rx = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    f.$or = [{ courseCode: rx }, { title: rx }];
  }
  return CourseOffering.find(f).select(COURSE_FIELDS).sort({ semester: 1, courseCode: 1 }).limit(1000).lean();
}

async function saveCourse(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const set = {};
  for (const k of ['title', 'credits', 'category', 'ltp', 'semester', 'internalMax', 'externalMax', 'prerequisites', 'isActive', 'level']) if (body[k] !== undefined) set[k] = body[k];
  if (set.category && !CATEGORIES.includes(set.category)) throw httpError(400, 'Unknown course type');
  if (set.credits !== undefined && (!Number.isFinite(Number(set.credits)) || Number(set.credits) < 0 || Number(set.credits) > 40)) throw httpError(400, 'Credits must be between 0 and 40');
  if (set.prerequisites) set.prerequisites = set.prerequisites.map((p) => ({ courseCode: String(p.courseCode || p).trim().toUpperCase(), minGrade: String(p.minGrade || '') })).filter((p) => p.courseCode);
  let doc;
  if (id) {
    doc = await CourseOffering.findOne({ rootAccountId: tenantId, _id: oid(id, 'course') });
    if (!doc) throw httpError(404, 'Course not found');
    doc.set(set);
  } else {
    if (!body.courseCode || !body.title) throw httpError(400, 'A course needs a code and a title');
    doc = new CourseOffering({ ...set, courseCode: String(body.courseCode).trim().toUpperCase(), rootAccountId: tenantId, accountId: tenantId });
  }
  await doc.save();
  await audit(ctx, tenantId, 'sis.course', doc._id, id ? 'sis.college.course_updated' : 'sis.college.course_created', { after: set });
  return doc.toObject();
}

// ——— Programme structures ———

async function programs(ctx) {
  const tenantId = tenantOf(ctx);
  const list = await Program.find({ rootAccountId: tenantId, isActive: true }).select('code name level durationTerms requiredCredits').sort({ code: 1 }).lean();
  const have = new Map((await ProgramStructure.find({ rootAccountId: tenantId }).select('programId semesters').lean()).map((s) => [String(s.programId), s]));
  return list.map((p) => ({ ...p, hasStructure: have.has(String(p._id)), semesters: semesterCount(p, have.get(String(p._id))) }));
}

async function structureFor(tenantId, programId) {
  if (!programId) return null;
  return ProgramStructure.findOne({ rootAccountId: tenantId, programId }).lean();
}

/** How many semesters a programme runs for: its rules, else the length set under Programs. */
function semesterCount(program, structure = null) {
  const n = Number(structure?.semesters || program?.durationTerms);
  return n >= 1 && n <= 12 ? n : 8;
}

/** Check a programme and semester before they go on a student record. `fields` may hold only one of them. */
async function checkPlace(tenantId, fields, student = null) {
  const programId = fields.programId === undefined ? student?.programId : fields.programId;
  const semester = Number((fields.college?.semester === undefined ? student?.college?.semester : fields.college.semester) || 0);
  if (!Number.isInteger(semester) || semester < 0 || semester > 12) throw httpError(400, 'Semester must be a whole number up to 12', 'BAD_SEMESTER');
  if (!programId) return;
  const program = await Program.findOne({ rootAccountId: tenantId, _id: oid(programId, 'programme') }).lean();
  if (!program) throw httpError(400, 'Programme not found', 'BAD_PROGRAMME');
  const changed = String(student?.programId || '') !== String(programId);
  if (changed && !program.isActive) throw httpError(400, `${program.code} is not in use any more`, 'BAD_PROGRAMME');
  const most = semesterCount(program, await structureFor(tenantId, program._id));
  if (semester > most) throw httpError(400, `${program.code} has ${most} semesters`, 'BAD_SEMESTER');
}

async function getStructure(ctx, programId) {
  const tenantId = tenantOf(ctx);
  const program = await Program.findOne({ rootAccountId: tenantId, _id: oid(programId, 'programme') }).lean();
  if (!program) throw httpError(404, 'Programme not found');
  const s = await structureFor(tenantId, program._id);
  return { program, structure: s || { ...new ProgramStructure({ programId: program._id, semesters: semesterCount(program) }).toObject(), _id: undefined } };
}

async function saveStructure(ctx, programId, body = {}) {
  const tenantId = tenantOf(ctx);
  const program = await Program.findOne({ rootAccountId: tenantId, _id: oid(programId, 'programme') }).lean();
  if (!program) throw httpError(404, 'Programme not found');
  const set = {};
  for (const k of ['framework', 'semesters', 'minCreditsPerSemester', 'maxCreditsPerSemester', 'requirements', 'pools', 'compulsory', 'exits', 'passInternalPercent', 'passExternalPercent', 'passTotalPercent', 'maxBacklogsToMoveUp', 'reexamGradeCap', 'scale']) if (body[k] !== undefined) set[k] = body[k];
  if (set.maxBacklogsToMoveUp !== undefined) {
    const n = set.maxBacklogsToMoveUp;
    if (n === null || n === '') set.maxBacklogsToMoveUp = null;
    else if (!Number.isInteger(Number(n)) || Number(n) < 0) throw httpError(400, 'Failed courses allowed must be a whole number, or empty for any number');
  }
  if (set.requirements) for (const r of set.requirements) if (!CATEGORIES.includes(r.category)) throw httpError(400, `Unknown course type: ${r.category}`);
  if (set.pools) set.pools = set.pools.map((p) => ({ ...p, courseCodes: (p.courseCodes || []).map((c) => String(c).trim().toUpperCase()).filter(Boolean) }));
  if (set.compulsory) set.compulsory = set.compulsory.map((c) => ({ semester: Number(c.semester), courseCode: String(c.courseCode).trim().toUpperCase() }));
  if (set.minCreditsPerSemester !== undefined && set.maxCreditsPerSemester !== undefined && Number(set.minCreditsPerSemester) > Number(set.maxCreditsPerSemester)) throw httpError(400, 'The credit minimum is above the maximum');
  if (set.scale) {
    set.scale = set.scale.map((g) => ({ min: Number(g.min), grade: String(g.grade), point: Number(g.point) })).sort((a, b) => b.min - a.min);
    if (!set.scale.length || set.scale[set.scale.length - 1].min !== 0) throw httpError(400, 'The lowest grade must start at 0');
  }
  const doc = await ProgramStructure.findOneAndUpdate(
    { rootAccountId: tenantId, programId: program._id },
    { $set: set, $setOnInsert: { rootAccountId: tenantId, accountId: tenantId, programId: program._id, ...(set.semesters === undefined ? { semesters: semesterCount(program) } : {}) } },
    { upsert: true, returnDocument: 'after', runValidators: true }
  ).lean();
  await audit(ctx, tenantId, 'sis.program_structure', doc._id, 'sis.college.structure_saved', { after: { program: program.code } });
  return doc;
}

// ——— Grades ———

function gradeFor(percent, scale) {
  if (percent === null || percent === undefined) return { grade: '', point: null };
  const g = (scale || ProgramStructure.UGC_SCALE).find((x) => percent >= x.min) || { grade: 'F', point: 0 };
  return { grade: g.grade, point: g.point };
}

/** Latest attempt of every course the student has a published (or, for staff, any) result in. */
async function latestResults(tenantId, studentId, { publishedOnly = false } = {}) {
  const f = { rootAccountId: tenantId, studentId, isLatest: true };
  if (publishedOnly) f.published = true;
  return CourseResult.find(f).lean();
}

function gpa(results) {
  const counted = results.filter((r) => r.gradePoint !== null && r.credits > 0);
  const credits = counted.reduce((a, r) => a + r.credits, 0);
  if (!credits) return null;
  return round2(counted.reduce((a, r) => a + r.credits * r.gradePoint, 0) / credits);
}

// ——— Registration ———

async function studentOr404(tenantId, studentId) {
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: oid(studentId, 'student') }).select('-medical').lean();
  if (!s) throw httpError(404, 'Student not found');
  return s;
}

/** A student may only see or change their own registration. */
function assertSelfOrOffice(ctx, student) {
  if (isOffice(ctx)) return;
  if (permissionRole(ctx.user) === 'student' && String(student.userId || '') === String(ctx.actorId)) return;
  throw httpError(403, 'You can only manage your own courses');
}

async function myStudentRecord(ctx) {
  const tenantId = tenantOf(ctx);
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, userId: ctx.actorId }).select('-medical').lean();
  if (!s) throw httpError(404, 'Your student record is not set up yet. Please contact the office.', 'NO_RECORD');
  return s;
}

function windowState(term, now = new Date()) {
  const opens = term.enrollmentOpenDate ? new Date(term.enrollmentOpenDate) : null;
  const closes = AcademicTerm.enrollmentClosesAt(term);
  const open = (!opens || now >= opens) && (!closes || now <= closes);
  return { opens, closes, open };
}

async function registrationView(ctx, studentId, termId) {
  const tenantId = tenantOf(ctx);
  const student = await studentOr404(tenantId, studentId);
  assertSelfOrOffice(ctx, student);
  const term = await AcademicTerm.findOne({ rootAccountId: tenantId, _id: oid(termId, 'term') }).lean();
  if (!term) throw httpError(404, 'Term not found');
  const semester = Number(student.college?.semester || 0);
  const structure = await structureFor(tenantId, student.programId);
  const reg = await CourseRegistration.findOne({ rootAccountId: tenantId, studentId: student._id, termId: term._id }).lean();
  const offered = await catalog(ctx, { semester: semester || undefined });
  const pools = (structure?.pools || []).filter((p) => !p.semester || p.semester === semester);
  const compulsory = (structure?.compulsory || []).filter((c) => c.semester === semester).map((c) => c.courseCode);
  const registered = (reg?.courses || []).filter((c) => c.status === 'registered');
  const credits = registered.reduce((a, c) => a + (c.credits || 0), 0);
  // A course that only another programme asks for is not one of this student's choices.
  const mine = new Set([...compulsory, ...pools.flatMap((p) => p.courseCodes), ...registered.map((c) => c.courseCode)]);
  const others = structure
    ? new Set((await ProgramStructure.find({ rootAccountId: tenantId, programId: { $ne: student.programId } }).select('compulsory pools').lean()).flatMap((s) => [...(s.compulsory || []).map((c) => c.courseCode), ...(s.pools || []).flatMap((p) => p.courseCodes)]))
    : new Set();
  const courses = offered.filter((c) => mine.has(c.courseCode) || !others.has(c.courseCode));
  return {
    student: { _id: student._id, firstName: student.firstName, lastName: student.lastName, admissionNumber: student.admissionNumber, programId: student.programId, semester },
    term: { _id: term._id, name: term.name },
    window: windowState(term),
    registration: reg,
    credits,
    limits: { min: structure?.minCreditsPerSemester ?? 0, max: structure?.maxCreditsPerSemester ?? 0 },
    compulsory,
    pools: pools.map((p) => ({ ...p, picked: registered.filter((c) => p.courseCodes.includes(c.courseCode)).length })),
    courses,
  };
}

async function passedSet(tenantId, studentId) {
  const res = await latestResults(tenantId, studentId);
  return new Map(res.filter((r) => r.passed).map((r) => [r.courseCode, r]));
}

/**
 * Add and drop courses. Rules: the add/drop window, prerequisites, courses already passed,
 * the credit limit and pool limits. The Office can go past the window or a rule with a reason.
 */
async function changeRegistration(ctx, studentId, termId, { add = [], drop = [], override } = {}) {
  const tenantId = tenantOf(ctx);
  const student = await studentOr404(tenantId, studentId);
  assertSelfOrOffice(ctx, student);
  const term = await AcademicTerm.findOne({ rootAccountId: tenantId, _id: oid(termId, 'term') }).lean();
  if (!term) throw httpError(404, 'Term not found');
  const office = isOffice(ctx);
  const overrideReason = office ? String(override || '').trim().slice(0, 200) : '';
  const semester = Number(student.college?.semester || 0);
  if (!semester) throw httpError(400, 'Set the student’s current semester first', 'NO_SEMESTER');
  if (!windowState(term).open && !overrideReason) throw httpError(409, 'Course registration is closed for this term', 'WINDOW_CLOSED');

  const structure = await structureFor(tenantId, student.programId);
  let reg = await CourseRegistration.findOne({ rootAccountId: tenantId, studentId: student._id, termId: term._id });
  if (!reg) reg = new CourseRegistration({ studentId: student._id, termId: term._id, programId: student.programId, semester, rootAccountId: tenantId, accountId: tenantId });
  if (reg.status === 'approved' && !office) throw httpError(409, 'Your courses are approved. Ask the office to change them.', 'APPROVED');

  // A choice not approved yet follows the student's current programme and semester.
  if (reg.status !== 'approved') Object.assign(reg, { semester, programId: student.programId });

  const addCodes = [...new Set(add.map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
  const dropCodes = new Set(drop.map((c) => String(c).trim().toUpperCase()));
  for (const c of reg.courses) {
    if (dropCodes.has(c.courseCode) && c.status === 'registered') {
      c.status = 'dropped';
      c.droppedAt = new Date();
    }
  }

  const offerings = await CourseOffering.find({ rootAccountId: tenantId, courseCode: { $in: addCodes }, isActive: true }).lean();
  const byCode = new Map(offerings.map((o) => [o.courseCode, o]));
  const passed = await passedSet(tenantId, student._id);
  const scale = structure?.scale || ProgramStructure.UGC_SCALE;
  const pointOf = (g) => scale.find((x) => x.grade === g)?.point ?? 0;
  const problems = [];

  for (const code of addCodes) {
    const o = byCode.get(code);
    if (!o) {
      problems.push({ courseCode: code, code: 'NOT_FOUND', message: `${code} is not in the catalog` });
      continue;
    }
    if (reg.courses.some((c) => c.courseCode === code && c.status === 'registered')) continue;
    if (passed.has(code) && !overrideReason) {
      problems.push({ courseCode: code, code: 'ALREADY_PASSED', message: `${code} is already passed` });
      continue;
    }
    const missing = (o.prerequisites || []).filter((p) => {
      const r = passed.get(p.courseCode);
      return !r || (p.minGrade && (r.gradePoint ?? 0) < pointOf(p.minGrade));
    });
    if (missing.length && !overrideReason) {
      problems.push({ courseCode: code, code: 'PREREQ_NOT_MET', message: `${code} needs ${missing.map((m) => m.courseCode + (m.minGrade ? ` (${m.minGrade} or better)` : '')).join(', ')}` });
      continue;
    }
    const pool = (structure?.pools || []).find((p) => (!p.semester || p.semester === semester) && p.courseCodes.includes(code));
    const existing = reg.courses.find((c) => c.courseCode === code);
    const entry = { offeringId: o._id, courseCode: code, title: o.title, credits: o.credits || 0, category: o.category || pool?.category || '', poolName: pool?.name || '', status: 'registered', addedAt: new Date(), droppedAt: null, addedBy: ctx.actorId, override: missing.length || passed.has(code) ? overrideReason : '' };
    if (existing) Object.assign(existing, entry);
    else reg.courses.push(entry);
  }

  const live = reg.courses.filter((c) => c.status === 'registered');
  const credits = live.reduce((a, c) => a + (c.credits || 0), 0);
  const max = structure?.maxCreditsPerSemester || 0;
  if (max && credits > max && !overrideReason) throw httpError(409, `That makes ${credits} credits; the most for a semester is ${max}`, 'CREDIT_LIMIT');
  for (const p of (structure?.pools || []).filter((x) => !x.semester || x.semester === semester)) {
    const n = live.filter((c) => p.courseCodes.includes(c.courseCode)).length;
    if (p.maxPick && n > p.maxPick && !overrideReason) throw httpError(409, `Choose at most ${p.maxPick} from ${p.name}`, 'POOL_FULL');
  }
  if (reg.status === 'submitted' && !office) reg.status = 'draft';
  await reg.save();
  await audit(ctx, tenantId, 'sis.course_registration', reg._id, 'sis.college.registration_changed', { after: { add: addCodes, drop: [...dropCodes], override: overrideReason || undefined } });
  if (reg.status === 'approved') await courseEnrollment.safely(courseEnrollment.syncRegistration({ tenantId, registrationId: reg._id, actorId: ctx.actorId }));
  return { registration: reg.toObject(), credits, problems };
}

/** Send the registration for approval: minimum credits, compulsory courses and pool minimums. */
async function submitRegistration(ctx, studentId, termId) {
  const tenantId = tenantOf(ctx);
  const student = await studentOr404(tenantId, studentId);
  assertSelfOrOffice(ctx, student);
  const reg = await CourseRegistration.findOne({ rootAccountId: tenantId, studentId: student._id, termId: oid(termId, 'term') });
  if (!reg) throw httpError(404, 'No courses chosen yet');
  const structure = await structureFor(tenantId, student.programId);
  const live = reg.courses.filter((c) => c.status === 'registered');
  const credits = live.reduce((a, c) => a + (c.credits || 0), 0);
  const gaps = [];
  if (structure?.minCreditsPerSemester && credits < structure.minCreditsPerSemester) gaps.push(`at least ${structure.minCreditsPerSemester} credits (now ${credits})`);
  for (const c of (structure?.compulsory || []).filter((x) => x.semester === reg.semester)) if (!live.some((l) => l.courseCode === c.courseCode)) gaps.push(c.courseCode);
  for (const p of (structure?.pools || []).filter((x) => !x.semester || x.semester === reg.semester)) {
    const n = live.filter((c) => p.courseCodes.includes(c.courseCode)).length;
    if (n < (p.minPick || 0)) gaps.push(`${p.minPick} from ${p.name}`);
  }
  if (gaps.length) throw httpError(409, `Still needed: ${gaps.join('; ')}`, 'INCOMPLETE');
  if (reg.status === 'draft') reg.status = 'submitted';
  await reg.save();
  return reg.toObject();
}

async function approveRegistration(ctx, registrationId) {
  const tenantId = tenantOf(ctx);
  const reg = await CourseRegistration.findOneAndUpdate(
    { rootAccountId: tenantId, _id: oid(registrationId, 'registration'), status: { $in: ['submitted', 'draft'] } },
    { $set: { status: 'approved', approvedBy: ctx.actorId, approvedAt: new Date() } },
    { returnDocument: 'after' }
  ).lean();
  if (!reg) throw httpError(404, 'Registration not found or already approved');
  await audit(ctx, tenantId, 'sis.course_registration', reg._id, 'sis.college.registration_approved');
  await courseEnrollment.safely(courseEnrollment.syncRegistration({ tenantId, registrationId: reg._id, actorId: ctx.actorId }));
  return reg;
}

/** Try again to enroll a student in approved courses that had no section, or no room, before. */
async function enrollRegistration(ctx, registrationId) {
  const tenantId = tenantOf(ctx);
  const reg = await CourseRegistration.findOne({ rootAccountId: tenantId, _id: oid(registrationId, 'registration'), status: 'approved' }).select('_id').lean();
  if (!reg) throw httpError(404, 'Approved registration not found');
  await courseEnrollment.syncRegistration({ tenantId, registrationId: reg._id, actorId: ctx.actorId });
  return { done: true };
}

async function termRegistrations(ctx, termId, { status } = {}) {
  const tenantId = tenantOf(ctx);
  const f = { rootAccountId: tenantId, termId: oid(termId, 'term') };
  if (status) f.status = String(status);
  const regs = await CourseRegistration.find(f).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: regs.map((r) => r.studentId) } }).select('firstName lastName admissionNumber college programId userId status').lean();
  const s = new Map(students.map((x) => [String(x._id), x]));
  const gaps = await courseEnrollment.choiceGaps({ tenantId, termId: f.termId, regs, students: s });
  const counts = {};
  for (const r of regs) for (const c of r.courses) if (c.status === 'registered') counts[c.courseCode] = (counts[c.courseCode] || 0) + 1;
  return {
    rows: regs.map((r) => ({ _id: r._id, status: r.status, semester: r.semester, student: s.get(String(r.studentId)) || null, credits: r.courses.filter((c) => c.status === 'registered').reduce((a, c) => a + c.credits, 0), courses: r.courses.filter((c) => c.status === 'registered').map((c) => c.courseCode),
      /** Approved courses the student is not in yet, and why. */
      notEnrolled: gaps.get(String(r._id)) || [] })),
    courseCounts: Object.entries(counts).map(([courseCode, n]) => ({ courseCode, students: n })).sort((a, b) => a.courseCode.localeCompare(b.courseCode)),
  };
}

// ——— Degree audit ———

/** Credits earned and still needed. The total is the programme's own, else the highest exit it is long enough to reach. */
function degreeProgress(structure, program, results) {
  const earnedBy = {};
  for (const r of results) if (r.passed) earnedBy[r.category || 'other'] = (earnedBy[r.category || 'other'] || 0) + (r.credits || 0);
  const totalEarned = Object.values(earnedBy).reduce((a, b) => a + b, 0);
  const requirements = (structure?.requirements || []).map((q) => ({ category: q.category, required: q.minCredits, earned: earnedBy[q.category] || 0, remaining: Math.max(0, q.minCredits - (earnedBy[q.category] || 0)) }));
  const semesters = semesterCount(program, structure);
  const programTotal = program?.requiredCredits || (structure?.exits || []).filter((e) => !e.afterSemester || e.afterSemester <= semesters).reduce((m, e) => Math.max(m, e.credits || 0), 0);
  return { totalEarned, requirements, programTotal };
}

/**
 * Credits earned against the programme's requirements, by course type, with CGPA and exits.
 * whatIf adds courses the student might take, with a grade they might get.
 */
async function degreeAudit(ctx, studentId, { whatIf = [] } = {}) {
  const tenantId = tenantOf(ctx);
  const student = await studentOr404(tenantId, studentId);
  assertSelfOrOffice(ctx, student);
  const structure = await structureFor(tenantId, student.programId);
  const scale = structure?.scale || ProgramStructure.UGC_SCALE;
  const actual = await latestResults(tenantId, student._id, { publishedOnly: !isOffice(ctx) });
  const extra = [];
  if (whatIf.length) {
    const codes = whatIf.map((w) => String(w.courseCode).trim().toUpperCase());
    const offs = await CourseOffering.find({ rootAccountId: tenantId, courseCode: { $in: codes } }).lean();
    const by = new Map(offs.map((o) => [o.courseCode, o]));
    for (const w of whatIf) {
      const code = String(w.courseCode).trim().toUpperCase();
      const o = by.get(code);
      if (!o) throw httpError(400, `${code} is not in the catalog`);
      const g = scale.find((x) => x.grade === String(w.grade)) || scale[scale.length - 2] || scale[0];
      extra.push({ courseCode: code, title: o.title, credits: o.credits || 0, category: o.category || '', grade: g.grade, gradePoint: g.point, passed: g.point > 0, hypothetical: true });
    }
  }
  const replaced = new Set(extra.map((e) => e.courseCode));
  const combined = [...actual.filter((r) => !replaced.has(r.courseCode)), ...extra];

  const program = student.programId ? await Program.findOne({ rootAccountId: tenantId, _id: student.programId }).select('durationTerms requiredCredits').lean() : null;
  const { totalEarned, requirements, programTotal } = degreeProgress(structure, program, combined);
  const semesters = semesterCount(program, structure);
  const exits = (structure?.exits || []).filter((e) => !e.afterSemester || e.afterSemester <= semesters).map((e) => ({ ...e, reached: totalEarned >= e.credits }));
  const backlogs = actual.filter((r) => r.passed === false).map((r) => ({ courseCode: r.courseCode, title: r.title, credits: r.credits, grade: r.grade }));
  return {
    student: { _id: student._id, firstName: student.firstName, lastName: student.lastName, semester: student.college?.semester || 0 },
    framework: structure?.framework || null,
    totalEarned,
    programTotal,
    requirements,
    exits,
    cgpa: gpa(actual),
    whatIfCgpa: extra.length ? gpa(combined) : null,
    backlogs,
    courses: combined.map((r) => ({ courseCode: r.courseCode, title: r.title, credits: r.credits, category: r.category, grade: r.grade, passed: r.passed, semester: r.semester, hypothetical: Boolean(r.hypothetical) })),
    complete: requirements.every((q) => q.remaining === 0) && (!programTotal || totalEarned >= programTotal),
  };
}

module.exports = {
  CATEGORIES,
  catalog,
  saveCourse,
  programs,
  getStructure,
  saveStructure,
  structureFor,
  semesterCount,
  checkPlace,
  degreeProgress,
  gradeFor,
  gpa,
  latestResults,
  myStudentRecord,
  registrationView,
  changeRegistration,
  submitRegistration,
  approveRegistration,
  enrollRegistration,
  termRegistrations,
  degreeAudit,
  studentOr404,
  assertSelfOrOffice,
};
