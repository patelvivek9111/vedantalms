/**
 * The end of a college term, one programme and semester at a time: who moves to the next
 * semester, who stays, and who completes the programme. Published results suggest the answer
 * and staff confirm it. Only the student's semester changes here; courses for the next term
 * come from the student's next course choice.
 */
const mongoose = require('mongoose');
const AcademicTerm = require('../../models/academicTerm.model');
const Program = require('../../models/program.model');
const ProgramStructure = require('../../models/sis/programStructure.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const CourseRegistration = require('../../models/sis/courseRegistration.model');
const CourseResult = require('../../models/sis/courseResult.model');
const SemesterMove = require('../../models/sis/semesterMove.model');
const Certificate = require('../../models/sis/certificate.model');
const { recordAuditEvent } = require('../academicAudit.service');
const { getInstitutionMode } = require('../tenancy/institutionMode.service');
const { withTransaction } = require('../../utils/withTransaction');
const college = require('./college.service');
const people = require('./people.service');

const NAME = 'firstName middleName lastName admissionNumber';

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

function audit(ctx, tenantId, entityType, entityId, action, extra = {}) {
  return recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId, ...extra });
}

const byName = (a, b) => String(a.admissionNumber).localeCompare(String(b.admissionNumber), undefined, { numeric: true });
const startOf = (t) => new Date(t.startDate || t.createdAt || 0).getTime();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function termOr404(tenantId, id) {
  const term = await AcademicTerm.findOne({ rootAccountId: tenantId, _id: oid(id, 'term') }).lean();
  if (!term) throw httpError(404, 'Term not found');
  return term;
}

async function programOr404(tenantId, id) {
  const program = await Program.findOne({ rootAccountId: tenantId, _id: oid(id, 'programme') }).lean();
  if (!program) throw httpError(404, 'Programme not found');
  return program;
}

/** Degree programmes, not school streams. */
const degreeProgrammes = (tenantId) => Program.find({ rootAccountId: tenantId, level: { $ne: 'school' } }).select('code name level durationTerms requiredCredits isActive').sort({ code: 1 }).lean();

/**
 * Students still waiting for a decision for this term. Left out: anyone who joined after it
 * ended, and anyone already decided for a later term, whose semester belongs to that term.
 */
async function undecided(tenantId, term, match = {}) {
  const terms = await AcademicTerm.find({ rootAccountId: tenantId }).select('startDate createdAt').lean();
  const thisOrLater = terms.filter((t) => String(t._id) === String(term._id) || startOf(t) > startOf(term)).map((t) => t._id);
  const [students, decided] = await Promise.all([
    StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled', programId: { $ne: null }, 'college.semester': { $gte: 1 }, ...match }).select(`${NAME} programId college admissionDate`).lean(),
    SemesterMove.distinct('studentId', { rootAccountId: tenantId, termId: { $in: thisOrLater } }),
  ]);
  const done = new Set(decided.map(String));
  return students.filter((s) => !done.has(String(s._id)) && !(term.endDate && s.admissionDate && new Date(s.admissionDate) > new Date(term.endDate)));
}

/** The term staff most likely came to close: the newest with published results, else the newest that has ended or started. */
async function likelyTerm(tenantId, terms) {
  const withResults = new Set((await CourseResult.distinct('termId', { rootAccountId: tenantId, published: true })).map(String));
  return terms.find((t) => withResults.has(String(t._id))) || terms.find((t) => t.endDate && new Date(t.endDate) <= new Date()) || terms.find((t) => startOf(t) <= Date.now()) || terms[0];
}

async function overview(ctx, { termId } = {}) {
  const tenantId = tenantOf(ctx);
  const [allTerms, programs, structures, mode] = await Promise.all([
    AcademicTerm.find({ rootAccountId: tenantId, status: { $ne: 'archived' } }).select('name startDate endDate status createdAt').lean(),
    degreeProgrammes(tenantId),
    ProgramStructure.find({ rootAccountId: tenantId }).select('programId semesters').lean(),
    getInstitutionMode(tenantId),
  ]);
  const terms = allTerms.sort((a, b) => startOf(b) - startOf(a));
  const term = termId ? await termOr404(tenantId, termId) : await likelyTerm(tenantId, terms);
  const structureOf = new Map(structures.map((s) => [String(s.programId), s]));
  const programmes = programs.map((p) => ({ _id: p._id, code: p.code, name: p.name, isActive: p.isActive, semesters: college.semesterCount(p, structureOf.get(String(p._id))) }));
  const degreeIds = programs.map((p) => p._id);

  // In a school that also runs degree courses, only students with half the answer are missing one.
  const half = [{ programId: { $in: degreeIds }, 'college.semester': { $not: { $gte: 1 } } }, { programId: null, 'college.semester': { $gte: 1 } }];
  const unplacedFilter = {
    rootAccountId: tenantId,
    status: 'enrolled',
    $or: mode === 'college' ? [{ programId: null }, { 'college.semester': { $not: { $gte: 1 } } }] : half,
  };
  const [unplaced, unplacedCount, waiting, moves] = await Promise.all([
    StudentRecord.find(unplacedFilter).select(`${NAME} classLevel programId college`).sort({ admissionNumber: 1 }).limit(500).lean(),
    StudentRecord.countDocuments(unplacedFilter),
    term ? undecided(tenantId, term, { programId: { $in: degreeIds } }) : [],
    term ? SemesterMove.find({ rootAccountId: tenantId, termId: term._id }).select('programId fromSemester').lean() : [],
  ]);

  const groups = new Map();
  const count = (programId, semester, field) => {
    const key = `${programId}|${semester}`;
    if (!groups.has(key)) groups.set(key, { programId: String(programId), semester, waiting: 0, decided: 0 });
    groups.get(key)[field] += 1;
  };
  for (const s of waiting) count(s.programId, s.college.semester, 'waiting');
  for (const m of moves) count(m.programId, m.fromSemester, 'decided');
  const order = new Map(programmes.map((p, i) => [String(p._id), i]));
  return {
    terms: terms.map((t) => ({ _id: t._id, name: t.name, endDate: t.endDate })),
    term: term ? { _id: term._id, name: term.name, endDate: term.endDate } : null,
    programmes,
    groups: [...groups.values()]
      .filter((g) => order.has(g.programId))
      .map((g) => {
        const p = programmes[order.get(g.programId)];
        return { ...g, code: p.code, name: p.name, last: g.semester >= p.semesters };
      })
      .sort((a, b) => order.get(a.programId) - order.get(b.programId) || a.semester - b.semester),
    unplaced: unplaced.map((s) => ({ _id: s._id, name: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' '), admissionNumber: s.admissionNumber, classLevel: s.classLevel, programId: s.programId, semester: s.college?.semester || 0 })),
    unplacedCount,
  };
}

/** The last published result of every course, so a re-exam still being marked does not hide the earlier one. */
function latestPublished(results) {
  const by = new Map();
  for (const r of results) {
    const have = by.get(r.courseCode);
    if (!have || r.attempt > have.attempt) by.set(r.courseCode, r);
  }
  return [...by.values()];
}

/**
 * How a student did this term and what that suggests: "up", "stay", "finish", or empty when
 * staff should decide. `blockers` are the rules that moving up or finishing would go past.
 */
function standing({ student, semester, last, registration, results, structure, program, termId }) {
  const sent = registration && registration.status !== 'draft' ? registration.courses.filter((c) => c.status === 'registered') : [];
  const ofTerm = results.filter((r) => String(r.termId || '') === String(termId) && r.passed !== null);
  const have = new Set(ofTerm.map((r) => r.courseCode));
  const latest = latestPublished(results.filter((r) => r.passed !== null));
  const backlogs = latest.filter((r) => r.passed === false).map((r) => r.courseCode).sort();
  const pending = sent.filter((c) => !have.has(c.courseCode)).map((c) => c.courseCode);
  const progress = college.degreeProgress(structure, program, latest);
  const limit = structure?.maxBacklogsToMoveUp;

  const blockers = [];
  const notes = [];
  if (pending.length) blockers.push(`No published result yet for ${pending.join(', ')}`);
  if (last) {
    if (backlogs.length) blockers.push(`Not passed yet: ${backlogs.join(', ')}`);
    const short = progress.requirements.filter((r) => r.remaining > 0).map((r) => `${r.remaining} ${r.category}`);
    if (progress.programTotal && progress.totalEarned < progress.programTotal) blockers.push(`${progress.totalEarned} of ${progress.programTotal} credits earned`);
    if (short.length) blockers.push(`Credits still needed: ${short.join(', ')}`);
  } else if (typeof limit === 'number' && backlogs.length > limit) {
    blockers.push(`${plural(backlogs.length, 'failed course')}, and the programme allows ${limit}`);
  }
  if (!last && backlogs.length) notes.push(`Still to pass: ${backlogs.join(', ')}`);

  let suggested = last ? 'finish' : 'up';
  if (pending.length) suggested = '';
  else if (blockers.length) suggested = 'stay';
  if (!sent.length && !ofTerm.length) {
    suggested = '';
    notes.push('No courses or results this term');
  } else if (registration && registration.semester < semester) {
    // Someone already changed the semester by hand.
    suggested = '';
    notes.push(`Took this term in semester ${registration.semester}, so may have been moved already`);
  }
  return {
    student: { _id: student._id, firstName: student.firstName, middleName: student.middleName, lastName: student.lastName, admissionNumber: student.admissionNumber },
    sgpa: college.gpa(latestPublished(ofTerm)),
    cgpa: college.gpa(latest),
    creditsEarned: progress.totalEarned,
    backlogs,
    blockers,
    notes,
    suggested,
  };
}

async function rowsFor(tenantId, term, program, semester) {
  const structure = await college.structureFor(tenantId, program._id);
  const semesters = college.semesterCount(program, structure);
  const students = (await undecided(tenantId, term, { programId: program._id, 'college.semester': semester })).sort(byName);
  const ids = students.map((s) => s._id);
  const [registrations, results] = await Promise.all([
    CourseRegistration.find({ rootAccountId: tenantId, termId: term._id, studentId: { $in: ids } }).lean(),
    CourseResult.find({ rootAccountId: tenantId, studentId: { $in: ids }, published: true }).select('studentId termId courseCode category credits gradePoint passed attempt').lean(),
  ]);
  const regOf = new Map(registrations.map((r) => [String(r.studentId), r]));
  const resultsOf = new Map();
  for (const r of results) {
    const k = String(r.studentId);
    if (!resultsOf.has(k)) resultsOf.set(k, []);
    resultsOf.get(k).push(r);
  }
  const last = semester >= semesters;
  return {
    last,
    semesters,
    rows: students.map((student) =>
      standing({ student, semester, last, structure, program, termId: term._id, registration: regOf.get(String(student._id)), results: resultsOf.get(String(student._id)) || [] })
    ),
  };
}

function semesterOf(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 12) throw httpError(400, 'Choose a semester');
  return n;
}

/** One programme and semester: how each student did, what is suggested, and who is already decided. */
async function group(ctx, termId, programId, semesterValue) {
  const tenantId = tenantOf(ctx);
  const semester = semesterOf(semesterValue);
  const [term, program] = await Promise.all([termOr404(tenantId, termId), programOr404(tenantId, programId)]);
  const { last, semesters, rows } = await rowsFor(tenantId, term, program, semester);
  const moves = await SemesterMove.find({ rootAccountId: tenantId, termId: term._id, programId: program._id, fromSemester: semester }).lean();
  const who = new Map((await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: moves.map((m) => m.studentId) } }).select(NAME).lean()).map((s) => [String(s._id), s]));
  return {
    term: { _id: term._id, name: term.name },
    program: { _id: program._id, code: program.code, name: program.name },
    semester,
    semesters,
    last,
    waiting: rows,
    decided: moves
      .filter((m) => who.has(String(m.studentId)))
      .map((m) => ({ student: who.get(String(m.studentId)), result: m.result, toSemester: m.toSemester, backlogs: m.backlogs, reason: m.reason }))
      .sort((a, b) => byName(a.student, b.student)),
  };
}

const RESULT = { up: 'moved', stay: 'stayed', finish: 'completed' };

/**
 * Decide some or all of a semester. `moves` is [{ studentId, to }] with "up", "stay" or
 * "finish". Going past a rule needs a reason, which is kept on that student's record.
 */
async function decide(ctx, termId, programId, semesterValue, { moves, reason } = {}) {
  const tenantId = tenantOf(ctx);
  const semester = semesterOf(semesterValue);
  if (!Array.isArray(moves) || !moves.length) throw httpError(400, 'No students to move');
  const [term, program] = await Promise.all([termOr404(tenantId, termId), programOr404(tenantId, programId)]);
  const { last, rows } = await rowsFor(tenantId, term, program, semester);
  const rowOf = new Map(rows.map((r) => [String(r.student._id), r]));
  const why = String(reason || '').trim().slice(0, 300);

  // Check every row before moving anyone.
  const seen = new Set();
  const plan = moves.map((m) => {
    const id = String(m.studentId || '');
    const row = rowOf.get(id);
    if (!row || seen.has(id)) throw httpError(409, 'This list changed while you were deciding. Reload the page and try again.', 'CONFLICT');
    seen.add(id);
    if (!RESULT[m.to]) throw httpError(400, 'Choose what happens to each student');
    if (m.to === 'up' && last) throw httpError(400, 'This is the last semester of the programme, so there is no next one');
    if (m.to === 'finish' && !last) throw httpError(400, 'Only students in the last semester can complete the programme');
    const past = m.to !== 'stay' && row.blockers.length > 0;
    if (past && !why) throw httpError(400, `Give a reason for going past the rules for ${row.student.firstName}: ${row.blockers.join('. ')}`, 'REASON_REQUIRED');
    return { row, to: m.to, reason: past ? why : '' };
  });

  let moved = 0;
  for (const { row, to, reason: pastRule } of plan) {
    const studentId = row.student._id;
    const toSemester = to === 'up' ? semester + 1 : semester;
    const record = {
      termId: term._id, studentId, programId: program._id, fromSemester: semester, toSemester, result: RESULT[to],
      sgpa: row.sgpa, cgpa: row.cgpa, creditsEarned: row.creditsEarned, backlogs: row.backlogs, reason: pastRule,
      decidedBy: ctx.actorId, rootAccountId: tenantId, accountId: tenantId,
    };
    const dropRecord = (session = null) => SemesterMove.deleteOne({ rootAccountId: tenantId, termId: term._id, studentId }, { session });
    if (to === 'finish') {
      await SemesterMove.create(record);
      try {
        await people.updateStudent(ctx, studentId, { status: 'alumni', leftDate: new Date() });
      } catch (err) {
        await dropRecord();
        throw err;
      }
    } else {
      await withTransaction(async (session) => {
        await SemesterMove.create([record], { session });
        // Also proves the student is still where this list said they were.
        const r = await StudentRecord.updateOne(
          { rootAccountId: tenantId, _id: studentId, status: 'enrolled', programId: program._id, 'college.semester': semester },
          { $set: { 'college.semester': toSemester, updatedBy: ctx.actorId } },
          { session }
        );
        if (!r.matchedCount) {
          if (!session) await dropRecord();
          throw httpError(409, `${row.student.firstName}’s record changed while you were deciding. Reload the page and try again.`, 'CONFLICT');
        }
      });
    }
    await audit(ctx, tenantId, 'sis.student', studentId, `sis.college.semester_${RESULT[to]}`, {
      before: { semester },
      after: { term: term.name, program: program.code, semester: toSemester, backlogs: row.backlogs, reason: pastRule || undefined },
      ...(pastRule ? { severity: 'warning' } : {}),
    });
    moved += 1;
  }
  return { moved };
}

/** Take back one decision, while the student is still where it put them and nothing has been built on it. */
async function undo(ctx, termId, studentId) {
  const tenantId = tenantOf(ctx);
  const sid = oid(studentId, 'student');
  const [term, student] = await Promise.all([termOr404(tenantId, termId), StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).lean()]);
  const move = await SemesterMove.findOne({ rootAccountId: tenantId, termId: term._id, studentId: sid }).lean();
  if (!move || !student) throw httpError(404, 'There is no decision for this student in this term');
  const finished = move.result === 'completed';
  const inPlace = finished ? student.status === 'alumni' : student.status === 'enrolled' && String(student.programId) === String(move.programId) && student.college?.semester === move.toSemester;
  if (!inPlace || (await SemesterMove.exists({ rootAccountId: tenantId, studentId: sid, createdAt: { $gt: move.createdAt } }))) {
    throw httpError(409, 'This student’s record has changed since. Change the semester on the student record instead.', 'CHANGED');
  }
  if (await Certificate.exists({ rootAccountId: tenantId, studentId: sid, type: 'tc', status: 'issued' })) throw httpError(409, 'A transfer certificate has been issued. The school admin has to cancel it first.', 'TC_EXISTS');
  if (move.result === 'moved') {
    const next = await CourseRegistration.findOne({ rootAccountId: tenantId, studentId: sid, termId: { $ne: term._id }, semester: move.toSemester, 'courses.status': 'registered' }).lean();
    if (next) throw httpError(409, `This student has already chosen courses for semester ${move.toSemester}. Drop those courses first.`, 'COURSES_CHOSEN');
  }
  if (finished) await people.updateStudent(ctx, sid, { status: 'enrolled', leftDate: null });
  await withTransaction(async (session) => {
    if (!finished) await StudentRecord.updateOne({ rootAccountId: tenantId, _id: sid }, { $set: { 'college.semester': move.fromSemester, updatedBy: ctx.actorId } }, { session });
    await SemesterMove.deleteOne({ rootAccountId: tenantId, _id: move._id }, { session });
  });
  await audit(ctx, tenantId, 'sis.student', sid, 'sis.college.semester_move_undone', { before: { result: move.result, semester: move.toSemester }, after: { semester: move.fromSemester }, severity: 'warning' });
  return { undone: true };
}

/** Put many students in a programme and semester at once, as after an import. */
async function place(ctx, { studentIds, programId, semester, batch } = {}) {
  const tenantId = tenantOf(ctx);
  if (!Array.isArray(studentIds) || !studentIds.length) throw httpError(400, 'Choose at least one student');
  if (studentIds.length > 500) throw httpError(400, 'Place at most 500 students at a time');
  const ids = [...new Set(studentIds.map(String))].map((id) => oid(id, 'student'));
  const set = { programId, college: { semester: semesterOf(semester) } };
  await college.checkPlace(tenantId, set);
  const update = { programId: oid(programId, 'programme'), 'college.semester': set.college.semester, updatedBy: ctx.actorId };
  if (String(batch || '').trim()) update['college.batch'] = String(batch).trim().slice(0, 20);
  const r = await StudentRecord.updateMany({ rootAccountId: tenantId, _id: { $in: ids }, status: 'enrolled' }, { $set: update });
  await audit(ctx, tenantId, 'sis.program', update.programId, 'sis.college.students_placed', { after: { students: ids.map(String), semester: set.college.semester, batch: update['college.batch'] } });
  return { placed: r.matchedCount };
}

module.exports = { overview, group, decide, undo, place };
