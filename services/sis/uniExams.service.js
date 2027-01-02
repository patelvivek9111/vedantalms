/**
 * University exams for colleges: exam sessions, exam forms and fees, attendance eligibility,
 * hall tickets, seating plans, internal and external marks, moderation, results with SGPA/CGPA,
 * backlogs and re-exams, and the ABC (credits) and NAD/DigiLocker files.
 */
const dayText = require('../../utils/dayText');
const crypto = require('crypto');
const mongoose = require('mongoose');
const UniExam = require('../../models/sis/uniExam.model');
const ExamForm = require('../../models/sis/examForm.model');
const CourseResult = require('../../models/sis/courseResult.model');
const CourseRegistration = require('../../models/sis/courseRegistration.model');
const CourseOffering = require('../../models/courseOffering.model');
const CourseSection = require('../../models/courseSection.model');
const AcademicTerm = require('../../models/academicTerm.model');
const Program = require('../../models/program.model');
const ProgramStructure = require('../../models/sis/programStructure.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const DailyAttendance = require('../../models/sis/dailyAttendance.model');
const SisCounter = require('../../models/sis/sisCounter.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');
const college = require('./college.service');
const { profileFor } = require('./govt.service');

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
const isAdmin = (ctx) => permissionRole(ctx.user) === 'admin';
const round2 = (n) => Math.round(n * 100) / 100;
const fullName = (s) => (s ? [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ') : '');

function audit(ctx, tenantId, entityType, entityId, action, extra = {}) {
  return recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId, ...extra });
}

async function examOr404(tenantId, id) {
  const e = await UniExam.findOne({ rootAccountId: tenantId, _id: oid(id, 'exam') });
  if (!e) throw httpError(404, 'Exam not found');
  return e;
}

// ——— Exam sessions ———

async function listExams(ctx, { termId } = {}) {
  const tenantId = tenantOf(ctx);
  const f = { rootAccountId: tenantId };
  if (termId) f.termId = oid(termId, 'term');
  if (!isOffice(ctx)) f.status = { $ne: 'draft' };
  return UniExam.find(f).sort({ createdAt: -1 }).lean();
}

async function saveExam(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const set = {};
  for (const k of ['name', 'kind', 'semesters', 'formOpens', 'formCloses', 'fee', 'feePerBacklog', 'minAttendance', 'rooms']) if (body[k] !== undefined) set[k] = body[k];
  if (body.termId !== undefined) {
    const term = await AcademicTerm.findOne({ rootAccountId: tenantId, _id: oid(body.termId, 'term') }).lean();
    if (!term) throw httpError(404, 'Term not found');
    set.termId = term._id;
  }
  if (body.programIds !== undefined) set.programIds = (body.programIds || []).map((p) => oid(p, 'programme'));
  if (body.papers !== undefined) {
    set.papers = (body.papers || []).map((p) => {
      const d = new Date(`${String(p.date || '').slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(d.getTime())) throw httpError(400, 'Each paper needs a date');
      return { courseCode: String(p.courseCode).trim().toUpperCase(), date: d, session: p.session === 'AN' ? 'AN' : 'FN', start: p.start || '', end: p.end || '' };
    });
  }
  if (set.rooms) set.rooms = set.rooms.map((r) => ({ name: String(r.name).trim(), capacity: Math.max(1, Number(r.capacity) || 1), columns: Math.max(1, Number(r.columns) || 4) })).filter((r) => r.name);
  let doc;
  if (id) {
    doc = await examOr404(tenantId, id);
    doc.set(set);
  } else {
    if (!set.name || !set.termId) throw httpError(400, 'An exam needs a name and a term');
    doc = new UniExam({ ...set, createdBy: ctx.actorId, rootAccountId: tenantId, accountId: tenantId });
  }
  await doc.save();
  await audit(ctx, tenantId, 'sis.uni_exam', doc._id, id ? 'sis.uniexam.updated' : 'sis.uniexam.created', { after: { name: doc.name } });
  return doc.toObject();
}

const FLOW = { draft: ['forms_open'], forms_open: ['forms_closed', 'draft'], forms_closed: ['marks_open', 'forms_open'], marks_open: ['published', 'forms_closed'], published: ['marks_open'] };

async function setStatus(ctx, id, { status } = {}) {
  const tenantId = tenantOf(ctx);
  const doc = await examOr404(tenantId, id);
  if (!(FLOW[doc.status] || []).includes(status)) throw httpError(409, `An exam that is ${doc.status.replace('_', ' ')} cannot go to ${String(status).replace('_', ' ')}`);
  if (doc.status === 'published' && !isAdmin(ctx)) throw httpError(403, 'Only the school admin can take back published results');
  doc.status = status;
  if (status === 'published') {
    doc.publishedAt = new Date();
    await CourseResult.updateMany({ rootAccountId: tenantId, examId: doc._id }, { $set: { published: true, publishedAt: doc.publishedAt } });
  }
  if (status === 'marks_open') await CourseResult.updateMany({ rootAccountId: tenantId, examId: doc._id }, { $set: { published: false } });
  await doc.save();
  await audit(ctx, tenantId, 'sis.uni_exam', doc._id, `sis.uniexam.${status}`);
  return doc.toObject();
}

// ——— Forms ———

async function attendancePercent(tenantId, studentId, term) {
  const f = { rootAccountId: tenantId, period: -1, 'entries.studentId': studentId };
  if (term?.startDate || term?.endDate) {
    f.date = {};
    if (term.startDate) f.date.$gte = term.startDate;
    if (term.endDate) f.date.$lte = term.endDate;
  }
  const regs = await DailyAttendance.find(f).select('entries').lean();
  let counted = 0;
  let got = 0;
  for (const r of regs) {
    const e = r.entries.find((x) => String(x.studentId) === String(studentId));
    if (!e || e.status === 'excused') continue;
    counted += 1;
    got += e.status === 'present' || e.status === 'late' ? 1 : e.status === 'half_day' ? 0.5 : 0;
  }
  return counted ? round2((got / counted) * 100) : null;
}

/** What goes on a student's form: this term's courses (regular) and any backlogs. */
async function formPreview(ctx, examId, studentId) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  const student = await college.studentOr404(tenantId, studentId);
  college.assertSelfOrOffice(ctx, student);
  const term = await AcademicTerm.findOne({ rootAccountId: tenantId, _id: exam.termId }).lean();
  const courses = [];
  if (exam.kind === 'regular') {
    const reg = await CourseRegistration.findOne({ rootAccountId: tenantId, studentId: student._id, termId: exam.termId, status: { $in: ['submitted', 'approved'] } }).lean();
    for (const c of reg?.courses || []) if (c.status === 'registered') courses.push({ courseCode: c.courseCode, title: c.title, credits: c.credits, backlog: false });
  }
  const latest = await college.latestResults(tenantId, student._id);
  for (const r of latest) {
    if (r.passed === false && !courses.some((c) => c.courseCode === r.courseCode)) courses.push({ courseCode: r.courseCode, title: r.title, credits: r.credits, backlog: true });
  }
  const backlogs = courses.filter((c) => c.backlog).length;
  const attendance = exam.kind === 'regular' ? await attendancePercent(tenantId, student._id, term) : null;
  const existing = await ExamForm.findOne({ rootAccountId: tenantId, examId: exam._id, studentId: student._id }).lean();
  return {
    exam: { _id: exam._id, name: exam.name, kind: exam.kind, status: exam.status, formOpens: exam.formOpens, formCloses: exam.formCloses, minAttendance: exam.minAttendance },
    student: { _id: student._id, name: fullName(student), admissionNumber: student.admissionNumber, semester: student.college?.semester || 0 },
    // Once a form is sent, it shows what was sent. A paper failed later does not belong to an older exam.
    courses: existing ? existing.courses : courses,
    fee: existing ? existing.fee : (courses.some((c) => !c.backlog) ? exam.fee : 0) + backlogs * exam.feePerBacklog,
    attendancePercent: attendance,
    shortage: attendance !== null && attendance < exam.minAttendance,
    form: existing,
  };
}

function formsOpen(exam, now = new Date()) {
  if (exam.status !== 'forms_open') return false;
  if (exam.formOpens && now < new Date(exam.formOpens)) return false;
  if (exam.formCloses && now > new Date(exam.formCloses)) return false;
  return true;
}

async function submitForm(ctx, examId, studentId, { courseCodes } = {}) {
  const tenantId = tenantOf(ctx);
  const preview = await formPreview(ctx, examId, studentId);
  const exam = await examOr404(tenantId, examId);
  if (!formsOpen(exam) && !isOffice(ctx)) throw httpError(409, 'Exam forms are not open', 'FORMS_CLOSED');
  if (preview.form) throw httpError(409, 'A form has already been sent for this exam', 'FORM_EXISTS');
  let courses = preview.courses;
  if (Array.isArray(courseCodes) && courseCodes.length) {
    const want = new Set(courseCodes.map((c) => String(c).toUpperCase()));
    courses = courses.filter((c) => want.has(c.courseCode));
  }
  if (!courses.length) throw httpError(400, 'There are no papers to write in this exam', 'NO_PAPERS');
  const backlogs = courses.filter((c) => c.backlog).length;
  const form = await ExamForm.create({
    examId: exam._id,
    studentId: preview.student._id,
    semester: preview.student.semester,
    courses,
    fee: (courses.some((c) => !c.backlog) ? exam.fee : 0) + backlogs * exam.feePerBacklog,
    attendancePercent: preview.attendancePercent,
    submittedBy: ctx.actorId,
    rootAccountId: tenantId,
    accountId: tenantId,
  });
  return form.toObject();
}

async function listForms(ctx, examId, { status } = {}) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  const f = { rootAccountId: tenantId, examId: exam._id };
  if (status) f.status = String(status);
  const forms = await ExamForm.find(f).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: forms.map((x) => x.studentId) } }).select('firstName lastName admissionNumber college').lean();
  const s = new Map(students.map((x) => [String(x._id), x]));
  return forms
    .map((x) => ({ ...x, student: s.get(String(x.studentId)) || null, shortage: x.attendancePercent !== null && x.attendancePercent < exam.minAttendance && !x.condoned }))
    .sort((a, b) => String(a.student?.admissionNumber || '').localeCompare(String(b.student?.admissionNumber || ''), undefined, { numeric: true }));
}

/** Office: record the fee, condone a shortage, approve (issues the hall ticket number) or reject. */
async function decideForm(ctx, formId, body = {}) {
  const tenantId = tenantOf(ctx);
  const form = await ExamForm.findOne({ rootAccountId: tenantId, _id: oid(formId, 'form') });
  if (!form) throw httpError(404, 'Form not found');
  const exam = await examOr404(tenantId, form.examId);
  if (body.feePaid !== undefined) {
    form.feePaid = Boolean(body.feePaid);
    form.feeReference = String(body.feeReference || form.feeReference || '').slice(0, 80);
  }
  if (body.condoned !== undefined) {
    if (body.condoned && !String(body.condoneReason || '').trim()) throw httpError(400, 'Give the reason for condoning the shortage');
    form.condoned = Boolean(body.condoned);
    form.condoneReason = String(body.condoneReason || '').slice(0, 300);
  }
  if (body.attendancePercent !== undefined && body.attendancePercent !== '') form.attendancePercent = Number(body.attendancePercent);
  if (body.status === 'rejected') {
    form.status = 'rejected';
    form.rejectReason = String(body.reason || '').slice(0, 300);
  }
  if (body.status === 'approved' && form.status !== 'approved') {
    // Keep the fee and condonation details even when approval has to wait.
    const blocked =
      !form.feePaid && form.fee > 0
        ? httpError(409, 'The exam fee has not been paid', 'FEE_UNPAID')
        : form.attendancePercent !== null && form.attendancePercent < exam.minAttendance && !form.condoned
          ? httpError(409, `Attendance is ${form.attendancePercent}%, below the ${exam.minAttendance}% needed`, 'ATTENDANCE_SHORT')
          : null;
    if (blocked) {
      await form.save();
      throw blocked;
    }
    const seq = await SisCounter.next(tenantId, `hallticket:${exam._id}`);
    form.status = 'approved';
    form.hallTicketNumber = `HT-${String(exam._id).slice(-4).toUpperCase()}-${String(seq).padStart(4, '0')}`;
    form.verifyCode = crypto.randomBytes(9).toString('base64url');
  }
  await form.save();
  await audit(ctx, tenantId, 'sis.exam_form', form._id, 'sis.uniexam.form_decided', { after: { status: form.status, feePaid: form.feePaid, condoned: form.condoned } });
  return form.toObject();
}

async function hallTicket(ctx, formId) {
  const tenantId = tenantOf(ctx);
  const form = await ExamForm.findOne({ rootAccountId: tenantId, _id: oid(formId, 'form') }).lean();
  if (!form) throw httpError(404, 'Form not found');
  const student = await college.studentOr404(tenantId, form.studentId);
  college.assertSelfOrOffice(ctx, student);
  if (form.status !== 'approved') throw httpError(409, 'The hall ticket is issued once the form is approved', 'NOT_APPROVED');
  const exam = await examOr404(tenantId, form.examId);
  const program = student.programId ? await Program.findOne({ rootAccountId: tenantId, _id: student.programId }).select('code name').lean() : null;
  const papers = exam.papers
    .filter((p) => form.courses.some((c) => c.courseCode === p.courseCode))
    .sort((a, b) => a.date - b.date || a.session.localeCompare(b.session))
    .map((p) => {
      const c = form.courses.find((x) => x.courseCode === p.courseCode);
      const seat = form.seats.find((x) => x.courseCode === p.courseCode);
      return { courseCode: p.courseCode, title: c?.title || '', date: p.date, session: p.session, start: p.start, end: p.end, room: seat?.room || '', seat: seat?.seat || null };
    });
  return {
    school: await profileFor(tenantId),
    exam: { name: exam.name, kind: exam.kind },
    hallTicketNumber: form.hallTicketNumber,
    verifyCode: form.verifyCode,
    student: { name: fullName(student), admissionNumber: student.admissionNumber, universityEnrollmentNumber: student.college?.universityEnrollmentNumber || '', semester: form.semester, program: program ? `${program.code} ${program.name}` : '' },
    papers,
  };
}

// ——— Seating ———

/**
 * Seat every approved candidate for each paper slot (date + session). Candidates are interleaved
 * by course so neighbours write different papers, then filled room by room.
 */
async function planSeating(ctx, examId) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  if (!exam.rooms.length) throw httpError(400, 'Add the exam rooms first', 'NO_ROOMS');
  const forms = await ExamForm.find({ rootAccountId: tenantId, examId: exam._id, status: 'approved' });
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: forms.map((f) => f.studentId) } }).select('admissionNumber').lean();
  const adm = new Map(students.map((s) => [String(s._id), s.admissionNumber]));
  const slots = new Map();
  for (const p of exam.papers) {
    const key = `${p.date.toISOString().slice(0, 10)}|${p.session}`;
    if (!slots.has(key)) slots.set(key, { date: p.date, session: p.session, courses: [] });
    slots.get(key).courses.push(p.courseCode);
  }
  const capacity = exam.rooms.reduce((a, r) => a + r.capacity, 0);
  for (const f of forms) f.seats = [];
  const plan = [];
  for (const slot of [...slots.values()].sort((a, b) => a.date - b.date || a.session.localeCompare(b.session))) {
    const queues = slot.courses.map((code) =>
      forms
        .filter((f) => f.courses.some((c) => c.courseCode === code))
        .sort((a, b) => String(adm.get(String(a.studentId))).localeCompare(String(adm.get(String(b.studentId))), undefined, { numeric: true }))
        .map((f) => ({ form: f, courseCode: code }))
    );
    const order = [];
    while (queues.some((q) => q.length)) for (const q of queues) if (q.length) order.push(q.shift());
    if (order.length > capacity) throw httpError(409, `${order.length} candidates on ${dayText(slot.date)} ${slot.session} but only ${capacity} seats`, 'ROOMS_FULL');
    let i = 0;
    const rooms = [];
    for (const room of exam.rooms) {
      const seated = [];
      for (let seat = 1; seat <= room.capacity && i < order.length; seat += 1, i += 1) {
        const { form, courseCode } = order[i];
        form.seats.push({ courseCode, date: slot.date, session: slot.session, room: room.name, seat });
        seated.push({ seat, admissionNumber: adm.get(String(form.studentId)), courseCode });
      }
      if (seated.length) rooms.push({ room: room.name, columns: room.columns, seats: seated });
    }
    plan.push({ date: slot.date, session: slot.session, candidates: order.length, rooms });
  }
  await Promise.all(forms.map((f) => f.save()));
  await audit(ctx, tenantId, 'sis.uni_exam', exam._id, 'sis.uniexam.seating_planned', { after: { slots: plan.length } });
  return plan;
}

// ——— Marks and results ———

async function canEnterMarks(ctx, tenantId, exam, courseCode) {
  if (isOffice(ctx)) return;
  // A re-exam is often held in a later term, so whoever taught these candidates the course may mark it too.
  const [off, candidates] = await Promise.all([
    CourseOffering.findOne({ rootAccountId: tenantId, courseCode }).select('_id').lean(),
    ExamForm.distinct('studentId', { rootAccountId: tenantId, examId: exam._id, status: 'approved', 'courses.courseCode': courseCode }),
  ]);
  const earlier = await CourseResult.distinct('termId', { rootAccountId: tenantId, courseCode, studentId: { $in: candidates }, examId: { $ne: exam._id } });
  const mine = off && (await CourseSection.exists({ rootAccountId: tenantId, offeringId: off._id, academicTermId: { $in: [exam.termId, ...earlier] }, instructorId: ctx.actorId }));
  if (!mine) throw httpError(403, 'Only the course teacher or the office can enter these marks', 'NOT_YOUR_COURSE');
}

/** Courses this teacher teaches, the terms, and any later exams their students sit again. */
async function myCourses(ctx) {
  const tenantId = tenantOf(ctx);
  const sections = await CourseSection.find({ rootAccountId: tenantId, instructorId: ctx.actorId }).select('offeringId academicTermId').lean();
  const offs = await CourseOffering.find({ rootAccountId: tenantId, _id: { $in: sections.map((x) => x.offeringId) } }).select('courseCode title credits').lean();
  return Promise.all(
    offs.map(async (o) => {
      const termIds = sections.filter((x) => String(x.offeringId) === String(o._id)).map((x) => x.academicTermId);
      const taught = await CourseResult.distinct('studentId', { rootAccountId: tenantId, courseCode: o.courseCode, termId: { $in: termIds } });
      const examIds = await ExamForm.distinct('examId', { rootAccountId: tenantId, status: 'approved', 'courses.courseCode': o.courseCode, studentId: { $in: taught } });
      return { ...o, termIds, examIds };
    })
  );
}

async function marksSheet(ctx, examId, courseCode) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  const code = String(courseCode).toUpperCase();
  const candidates = async () => {
    const forms = await ExamForm.find({ rootAccountId: tenantId, examId: exam._id, status: 'approved', 'courses.courseCode': code }).lean();
    return StudentRecord.find({ rootAccountId: tenantId, _id: { $in: forms.map((f) => f.studentId) } }).select('firstName lastName admissionNumber college').lean();
  };
  // Read while checking who is asking; nothing is sent unless that check passes.
  const [, offering, students, results] = await Promise.all([
    canEnterMarks(ctx, tenantId, exam, code),
    CourseOffering.findOne({ rootAccountId: tenantId, courseCode: code }).lean(),
    candidates(),
    CourseResult.find({ rootAccountId: tenantId, examId: exam._id, courseCode: code }).lean(),
  ]);
  const r = new Map(results.map((x) => [String(x.studentId), x]));
  return {
    exam: { _id: exam._id, name: exam.name, status: exam.status, kind: exam.kind },
    course: { courseCode: code, title: offering?.title || '', credits: offering?.credits || 0, internalMax: offering?.internalMax ?? 30, externalMax: offering?.externalMax ?? 70 },
    editable: exam.status === 'marks_open',
    rows: students
      .sort((a, b) => String(a.admissionNumber).localeCompare(String(b.admissionNumber), undefined, { numeric: true }))
      .map((s) => {
        const x = r.get(String(s._id));
        return { student: s, internal: x?.internal ?? null, external: x?.external ?? null, absent: Boolean(x?.absent), moderation: x?.moderation || 0, total: x?.total ?? null, grade: x?.grade || '', passed: x?.passed ?? null, attempt: x?.attempt || null };
      }),
  };
}

function capGrade(g, cap, scale) {
  if (!cap) return g;
  const c = scale.find((x) => x.grade === cap);
  if (!c || g.point === null || g.point <= c.point) return g;
  return { grade: c.grade, point: c.point };
}

/** Work out total, grade and pass from the marks and the programme's pass rules. */
function evaluate(r, structure) {
  const s = structure || {};
  const scale = s.scale || ProgramStructure.UGC_SCALE;
  if (r.absent) return { total: null, percent: null, grade: 'Ab', gradePoint: 0, passed: false };
  if (r.internal === null || r.external === null) return { total: null, percent: null, grade: '', gradePoint: null, passed: null };
  const ext = Math.min(r.externalMax, r.external + (r.moderation || 0));
  const total = r.internal + ext;
  const max = r.internalMax + r.externalMax;
  const percent = max ? round2((total / max) * 100) : 0;
  const passed =
    (r.internalMax ? (r.internal / r.internalMax) * 100 >= (s.passInternalPercent ?? 40) : true) &&
    (r.externalMax ? (ext / r.externalMax) * 100 >= (s.passExternalPercent ?? 40) : true) &&
    percent >= (s.passTotalPercent ?? 40);
  let g = passed ? college.gradeFor(percent, scale) : { grade: 'F', point: 0 };
  if (passed && r.attempt > 1) g = capGrade(g, s.reexamGradeCap, scale);
  return { total: round2(total), percent, grade: g.grade, gradePoint: g.point, passed };
}

async function recompute(tenantId, result, structure) {
  Object.assign(result, evaluate(result, structure));
}

async function saveMarks(ctx, examId, courseCode, { rows = [] } = {}) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  const code = String(courseCode).toUpperCase();
  await canEnterMarks(ctx, tenantId, exam, code);
  if (exam.status !== 'marks_open') throw httpError(409, 'Marks entry is not open for this exam', 'MARKS_CLOSED');
  const offering = await CourseOffering.findOne({ rootAccountId: tenantId, courseCode: code }).lean();
  if (!offering) throw httpError(404, 'Course not found');
  const term = await AcademicTerm.findOne({ rootAccountId: tenantId, _id: exam.termId }).lean();
  const forms = await ExamForm.find({ rootAccountId: tenantId, examId: exam._id, status: 'approved', 'courses.courseCode': code }).lean();
  const allowed = new Map(forms.map((f) => [String(f.studentId), f]));
  const iMax = offering.internalMax ?? 30;
  const eMax = offering.externalMax ?? 70;
  for (const row of rows) {
    const sid = String(row.studentId || '');
    const form = allowed.get(sid);
    if (!form) throw httpError(400, 'A student in the sheet has no approved form for this paper');
    const num = (v, max, label) => {
      if (v === undefined || v === null || v === '') return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > max) throw httpError(400, `${label} must be between 0 and ${max}`);
      return n;
    };
    const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: oid(sid) }).select('programId').lean();
    const structure = await college.structureFor(tenantId, student?.programId);
    let result = await CourseResult.findOne({ rootAccountId: tenantId, examId: exam._id, courseCode: code, studentId: oid(sid) });
    if (!result) {
      const previous = await CourseResult.find({ rootAccountId: tenantId, studentId: oid(sid), courseCode: code, examId: { $ne: exam._id } }).sort({ createdAt: -1 }).lean();
      result = new CourseResult({
        studentId: oid(sid),
        examId: exam._id,
        termId: exam.termId,
        // A re-exam counts towards the semester the course was first taken in, not the one the student is in now.
        semester: previous[0]?.semester || form.semester,
        courseCode: code,
        title: offering.title,
        credits: offering.credits || 0,
        category: offering.category || '',
        internalMax: iMax,
        externalMax: eMax,
        attempt: previous.length + 1,
        // A re-exam keeps the internal marks already earned unless new ones are given.
        internal: previous[0]?.internal ?? null,
        rootAccountId: tenantId,
        accountId: tenantId,
      });
    }
    const internal = num(row.internal, iMax, 'Internal marks');
    if (internal !== null || row.internal === '') result.internal = internal;
    result.external = num(row.external, eMax, 'External marks');
    result.absent = Boolean(row.absent);
    result.enteredBy = ctx.actorId;
    await recompute(tenantId, result, structure);
    result.isLatest = true;
    await result.save();
    await CourseResult.updateMany({ rootAccountId: tenantId, studentId: result.studentId, courseCode: code, _id: { $ne: result._id } }, { $set: { isLatest: false } });
  }
  await audit(ctx, tenantId, 'sis.uni_exam', exam._id, 'sis.uniexam.marks_saved', { after: { courseCode: code, rows: rows.length, term: term?.name } });
  return marksSheet(ctx, examId, code);
}

/** Grace marks (school admin): add up to `marks` to anyone who failed by that much or less. */
async function moderate(ctx, examId, { courseCode, marks } = {}) {
  const tenantId = tenantOf(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin can moderate results');
  const exam = await examOr404(tenantId, examId);
  if (exam.status !== 'marks_open') throw httpError(409, 'Moderation happens while marks entry is open', 'MARKS_CLOSED');
  const grace = Number(marks);
  if (!Number.isFinite(grace) || grace <= 0 || grace > 10) throw httpError(400, 'Grace marks must be between 1 and 10');
  const f = { rootAccountId: tenantId, examId: exam._id, passed: false, absent: false };
  if (courseCode) f.courseCode = String(courseCode).toUpperCase();
  const failed = await CourseResult.find(f);
  let lifted = 0;
  for (const r of failed) {
    const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: r.studentId }).select('programId').lean();
    const structure = await college.structureFor(tenantId, student?.programId);
    const trial = { ...r.toObject(), moderation: grace };
    const ev = evaluate(trial, structure);
    if (!ev.passed) continue;
    // Give only what is needed to pass.
    let need = 1;
    while (need < grace && !evaluate({ ...r.toObject(), moderation: need }, structure).passed) need += 1;
    r.moderation = need;
    await recompute(tenantId, r, structure);
    await r.save();
    lifted += 1;
  }
  await audit(ctx, tenantId, 'sis.uni_exam', exam._id, 'sis.uniexam.moderated', { after: { courseCode, marks: grace, lifted }, severity: 'warning' });
  return { lifted };
}

/** Semester-wise results with SGPA, CGPA and backlogs. Students see published results only. */
async function studentResults(ctx, studentId) {
  const tenantId = tenantOf(ctx);
  const student = await college.studentOr404(tenantId, studentId);
  college.assertSelfOrOffice(ctx, student);
  const f = { rootAccountId: tenantId, studentId: student._id };
  if (!isOffice(ctx)) f.published = true;
  const all = await CourseResult.find(f).sort({ semester: 1, courseCode: 1, attempt: 1 }).lean();
  const exams = await UniExam.find({ rootAccountId: tenantId, _id: { $in: [...new Set(all.map((r) => String(r.examId)))] } }).select('name kind').lean();
  const examName = new Map(exams.map((e) => [String(e._id), e.name]));
  const bySem = new Map();
  for (const r of all) {
    if (!bySem.has(r.semester)) bySem.set(r.semester, []);
    bySem.get(r.semester).push({ ...r, exam: examName.get(String(r.examId)) || '' });
  }
  const latest = all.filter((r) => r.isLatest);
  return {
    student: { _id: student._id, name: fullName(student), admissionNumber: student.admissionNumber },
    semesters: [...bySem.entries()].map(([semester, rows]) => ({ semester, sgpa: college.gpa(rows.filter((r) => r.isLatest)), credits: rows.filter((r) => r.isLatest && r.passed).reduce((a, r) => a + r.credits, 0), rows })),
    cgpa: college.gpa(latest),
    creditsEarned: latest.filter((r) => r.passed).reduce((a, r) => a + r.credits, 0),
    backlogs: latest.filter((r) => r.passed === false).map((r) => r.courseCode),
  };
}

async function examResults(ctx, examId) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  const results = await CourseResult.find({ rootAccountId: tenantId, examId: exam._id }).lean();
  const byCourse = {};
  for (const r of results) {
    const c = (byCourse[r.courseCode] = byCourse[r.courseCode] || { courseCode: r.courseCode, title: r.title, entered: 0, passed: 0, failed: 0, absent: 0 });
    if (r.total !== null || r.absent) c.entered += 1;
    if (r.absent) c.absent += 1;
    else if (r.passed) c.passed += 1;
    else if (r.passed === false) c.failed += 1;
  }
  const forms = await ExamForm.find({ rootAccountId: tenantId, examId: exam._id, status: 'approved' }).select('courses').lean();
  for (const f of forms) for (const c of f.courses) {
    const e = (byCourse[c.courseCode] = byCourse[c.courseCode] || { courseCode: c.courseCode, title: c.title, entered: 0, passed: 0, failed: 0, absent: 0 });
    e.candidates = (e.candidates || 0) + 1;
  }
  return { exam: exam.toObject(), courses: Object.values(byCourse).sort((a, b) => a.courseCode.localeCompare(b.courseCode)) };
}

// ——— ABC and NAD files ———

async function publishedRows(tenantId, exam) {
  const results = await CourseResult.find({ rootAccountId: tenantId, examId: exam._id, published: true }).sort({ studentId: 1, courseCode: 1 }).lean();
  const students = await StudentRecord.find({ rootAccountId: tenantId, _id: { $in: results.map((r) => r.studentId) } }).select('firstName middleName lastName admissionNumber ids college programId dateOfBirth gender').lean();
  return { results, students: new Map(students.map((s) => [String(s._id), s])) };
}

/** Credits for the Academic Bank of Credits, one row per course, keyed by APAAR (ABC) ID. */
async function abcExport(ctx, examId) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  if (exam.status !== 'published') throw httpError(409, 'Publish the results first', 'NOT_PUBLISHED');
  const term = await AcademicTerm.findOne({ rootAccountId: tenantId, _id: exam.termId }).lean();
  const { results, students } = await publishedRows(tenantId, exam);
  const columns = ['APAAR/ABC ID', 'Student name', 'Enrolment number', 'Semester', 'Session', 'Course code', 'Course title', 'Credits', 'Credits earned', 'Grade', 'Grade point', 'Result date'];
  const missing = new Set();
  const rows = results.map((r) => {
    const s = students.get(String(r.studentId));
    if (!s?.ids?.apaarId) missing.add(fullName(s));
    return [s?.ids?.apaarId || '', fullName(s), s?.college?.universityEnrollmentNumber || s?.admissionNumber || '', r.semester, term?.name || '', r.courseCode, r.title, r.credits, r.passed ? r.credits : 0, r.grade, r.gradePoint ?? '', (exam.publishedAt || new Date()).toISOString().slice(0, 10)];
  });
  return { columns, rows, missingApaar: [...missing].filter(Boolean), uploadedAt: results.find((r) => r.abcUploadedAt)?.abcUploadedAt || null };
}

async function markAbcUploaded(ctx, examId) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  const r = await CourseResult.updateMany({ rootAccountId: tenantId, examId: exam._id, published: true }, { $set: { abcUploadedAt: new Date() } });
  await audit(ctx, tenantId, 'sis.uni_exam', exam._id, 'sis.uniexam.abc_uploaded', { after: { rows: r.modifiedCount } });
  return { marked: r.modifiedCount };
}

/** Marksheet data for NAD / DigiLocker, one row per student. Uploading needs the school's NAD registration. */
async function nadExport(ctx, examId) {
  const tenantId = tenantOf(ctx);
  const exam = await examOr404(tenantId, examId);
  if (exam.status !== 'published') throw httpError(409, 'Publish the results first', 'NOT_PUBLISHED');
  const school = await profileFor(tenantId);
  const term = await AcademicTerm.findOne({ rootAccountId: tenantId, _id: exam.termId }).lean();
  const { results, students } = await publishedRows(tenantId, exam);
  const programs = new Map((await Program.find({ rootAccountId: tenantId }).select('code name').lean()).map((p) => [String(p._id), p]));
  const by = new Map();
  for (const r of results) {
    if (!by.has(String(r.studentId))) by.set(String(r.studentId), []);
    by.get(String(r.studentId)).push(r);
  }
  const maxSubjects = Math.max(0, ...[...by.values()].map((l) => l.length));
  const columns = ['ORG_NAME', 'ACADEMIC_COURSE_ID', 'COURSE_NAME', 'SESSION', 'REGN_NO', 'CNAME', 'GENDER', 'DOB', 'ABC_ACCOUNT_ID', 'SEM', 'SGPA', 'TOT_CREDIT', 'RESULT'];
  for (let i = 1; i <= maxSubjects; i += 1) columns.push(`SUB${i}`, `SUB${i}NM`, `SUB${i}_CREDIT`, `SUB${i}_GRADE`, `SUB${i}_GRADE_POINTS`);
  const rows = [...by.entries()].map(([sid, list]) => {
    const s = students.get(sid);
    const p = s?.programId ? programs.get(String(s.programId)) : null;
    const row = [
      school.name, p?.code || '', p?.name || '', term?.name || '', s?.college?.universityEnrollmentNumber || s?.admissionNumber || '', fullName(s).toUpperCase(),
      s?.gender === 'male' ? 'M' : s?.gender === 'female' ? 'F' : s?.gender === 'other' ? 'T' : '', s?.dateOfBirth ? new Date(s.dateOfBirth).toISOString().slice(0, 10) : '', s?.ids?.apaarId || '',
      list[0]?.semester || '', college.gpa(list) ?? '', list.filter((r) => r.passed).reduce((a, r) => a + r.credits, 0), list.every((r) => r.passed) ? 'PASS' : 'FAIL',
    ];
    for (let i = 0; i < maxSubjects; i += 1) {
      const r = list[i];
      row.push(r?.courseCode || '', r?.title || '', r?.credits ?? '', r?.grade || '', r?.gradePoint ?? '');
    }
    return row;
  });
  return { columns, rows, uploadEnabled: Boolean(process.env.NAD_API_KEY) };
}

module.exports = {
  myCourses,
  listExams,
  saveExam,
  setStatus,
  formPreview,
  submitForm,
  listForms,
  decideForm,
  hallTicket,
  planSeating,
  marksSheet,
  saveMarks,
  moderate,
  studentResults,
  examResults,
  abcExport,
  markAbcUploaded,
  nadExport,
  evaluate,
};
