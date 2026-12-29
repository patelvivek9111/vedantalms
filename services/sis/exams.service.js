/**
 * Exams and report cards: exam set-up and date sheet, marks entry by subject teachers, co-scholastic
 * and NEP holistic records by class teachers, CBSE / state-board / holistic report cards, and promotion.
 */
const mongoose = require('mongoose');
const Exam = require('../../models/sis/exam.model');
const ExamMark = require('../../models/sis/examMark.model');
const ReportCardSettings = require('../../models/sis/reportCardSettings.model');
const TermAssessment = require('../../models/sis/termAssessment.model');
const PromotionRecord = require('../../models/sis/promotionRecord.model');
const ClassGroup = require('../../models/sis/classGroup.model');
const ClassSubject = require('../../models/sis/classSubject.model');
const StudentRecord = require('../../models/sis/studentRecord.model');
const DailyAttendance = require('../../models/sis/dailyAttendance.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');
const { summarise } = require('./attendance.service');

const { HPC_LEVELS } = TermAssessment;

const { withTransaction } = require('../../utils/withTransaction');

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
const label = (c) => (c ? (c.section ? `${c.classLevel}-${c.section}` : c.classLevel) : '');
const round1 = (n) => Math.round(n * 10) / 10;

async function audit(ctx, tenantId, entityType, entityId, action, extra = {}) {
  await recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId, ...extra });
}

// ——— Settings ———

async function settingsFor(tenantId) {
  const doc = await ReportCardSettings.findOne({ rootAccountId: tenantId }).lean();
  return doc || new ReportCardSettings().toObject();
}

async function getSettings(ctx) {
  return settingsFor(tenantOf(ctx));
}

async function saveSettings(ctx, body = {}) {
  const tenantId = tenantOf(ctx);
  const set = {};
  for (const k of ['format', 'scale', 'passPercent', 'compartmentSubjects', 'coScholasticAreas', 'hpcDomains', 'showRank', 'principalName', 'respectFeeHold']) if (body[k] !== undefined) set[k] = body[k];
  if (body.divisions !== undefined) {
    const d = body.divisions || {};
    const n = (v) => Number(v);
    const divisions = { distinction: n(d.distinction), first: n(d.first), second: n(d.second) };
    if (Object.values(divisions).some((v) => !Number.isFinite(v) || v < 0 || v > 100)) throw httpError(400, 'Division marks must be between 0 and 100');
    if (!(divisions.distinction >= divisions.first && divisions.first >= divisions.second)) {
      throw httpError(400, 'Distinction must be at least First division, and First at least Second');
    }
    set.divisions = divisions;
  }
  if (set.scale) {
    if (!Array.isArray(set.scale) || !set.scale.length) throw httpError(400, 'The grading scale needs at least one grade');
    set.scale = set.scale.map((g) => ({ min: Number(g.min), grade: String(g.grade).slice(0, 4), point: Number(g.point) || 0 })).sort((a, b) => b.min - a.min);
    if (set.scale[set.scale.length - 1].min !== 0) throw httpError(400, 'The lowest grade must start at 0');
  }
  const doc = await ReportCardSettings.findOneAndUpdate(
    { rootAccountId: tenantId },
    { $set: set, $setOnInsert: { rootAccountId: tenantId, accountId: tenantId } },
    { upsert: true, returnDocument: 'after', runValidators: true }
  ).lean();
  await audit(ctx, tenantId, 'sis.report_card_settings', doc._id, 'sis.exams.settings_updated', { after: set });
  return doc;
}

function gradeFor(pct, scale) {
  if (pct === null || pct === undefined) return '';
  return (scale.find((g) => pct >= g.min) || scale[scale.length - 1]).grade;
}

// ——— Exams ———

async function teacherClassLevels(tenantId, userId) {
  const taught = await ClassSubject.find({ rootAccountId: tenantId, teacherId: userId }).distinct('classGroupId');
  const classes = await ClassGroup.find({ rootAccountId: tenantId, $or: [{ _id: { $in: taught } }, { classTeacherId: userId }] }).select('classLevel').lean();
  return [...new Set(classes.map((c) => c.classLevel))];
}

async function listExams(ctx, { academicYear } = {}) {
  const tenantId = tenantOf(ctx);
  const filter = { rootAccountId: tenantId };
  if (academicYear) filter.academicYear = String(academicYear);
  if (!isOffice(ctx)) {
    filter.classLevels = { $in: await teacherClassLevels(tenantId, ctx.actorId) };
    filter.status = { $ne: 'draft' };
  }
  return Exam.find(filter).sort({ academicYear: -1, createdAt: 1 }).lean();
}

function cleanExam(body) {
  const data = {};
  for (const k of ['academicYear', 'name', 'term', 'weight']) if (body[k] !== undefined) data[k] = body[k];
  if (body.classLevels !== undefined) data.classLevels = [...new Set((body.classLevels || []).map((c) => String(c).trim()).filter(Boolean))];
  if (body.components !== undefined) {
    const comps = (body.components || []).map((c) => ({ key: String(c.key || c.label || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 20), label: String(c.label || c.key), maxMarks: Number(c.maxMarks) }));
    if (!comps.length) throw httpError(400, 'An exam needs at least one marks column');
    if (new Set(comps.map((c) => c.key)).size !== comps.length) throw httpError(400, 'Marks columns need different names');
    data.components = comps;
  }
  if (body.papers !== undefined) {
    data.papers = (body.papers || []).map((p) => {
      const d = new Date(`${String(p.date || '').slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(d.getTime())) throw httpError(400, 'Each paper needs a date');
      return { ...(p._id ? { _id: p._id } : {}), classLevel: String(p.classLevel), subject: String(p.subject), date: d, start: p.start || '', end: p.end || '', room: p.room || '' };
    });
  }
  return data;
}

async function saveExam(ctx, id, body = {}) {
  const tenantId = tenantOf(ctx);
  const data = cleanExam(body);
  let doc;
  if (id) {
    doc = await Exam.findOne({ rootAccountId: tenantId, _id: oid(id, 'exam') });
    if (!doc) throw httpError(404, 'Exam not found');
    if (data.components && (await ExamMark.exists({ rootAccountId: tenantId, examId: doc._id }))) {
      const old = doc.components.map((c) => `${c.key}:${c.maxMarks}`).join();
      if (old !== data.components.map((c) => `${c.key}:${c.maxMarks}`).join()) throw httpError(409, 'Marks have been entered, so the marks columns cannot change');
    }
    doc.set(data);
  } else {
    doc = new Exam({ ...data, createdBy: ctx.actorId, rootAccountId: tenantId, accountId: tenantId });
  }
  await doc.save();
  await audit(ctx, tenantId, 'sis.exam', doc._id, id ? 'sis.exams.updated' : 'sis.exams.created', { after: { name: doc.name } });
  return doc.toObject();
}

const STATUS_FLOW = { draft: ['marks_open'], marks_open: ['locked', 'draft'], locked: ['published', 'marks_open'], published: ['locked'] };

async function setStatus(ctx, id, { status } = {}) {
  const tenantId = tenantOf(ctx);
  const doc = await Exam.findOne({ rootAccountId: tenantId, _id: oid(id, 'exam') });
  if (!doc) throw httpError(404, 'Exam not found');
  if (!(STATUS_FLOW[doc.status] || []).includes(status)) throw httpError(409, `An exam that is ${doc.status.replace('_', ' ')} cannot go to ${String(status).replace('_', ' ')}`);
  if (doc.status === 'published' && !isAdmin(ctx)) throw httpError(403, 'Only the school admin can take back published results');
  doc.status = status;
  if (status === 'published') doc.publishedAt = new Date();
  await doc.save();
  await audit(ctx, tenantId, 'sis.exam', doc._id, `sis.exams.${status}`, { severity: status === 'locked' && doc.publishedAt ? 'warning' : 'info' });
  return doc.toObject();
}

/** The date sheet for a class (any signed-in school user; parents through the parent app). */
async function dateSheet(tenantId, classLevel, academicYear) {
  const exams = await Exam.find({ rootAccountId: tenantId, classLevels: classLevel, status: { $ne: 'draft' }, ...(academicYear ? { academicYear } : {}) }).sort({ createdAt: 1 }).lean();
  return exams.map((e) => ({ _id: e._id, name: e.name, term: e.term, papers: e.papers.filter((p) => p.classLevel === classLevel).sort((a, b) => a.date - b.date) }));
}

// ——— Marks entry ———

async function rosterOf(tenantId, cls) {
  const students = await StudentRecord.find({ rootAccountId: tenantId, status: 'enrolled', classLevel: cls.classLevel, section: cls.section }).select('firstName middleName lastName admissionNumber rollNumber').lean();
  return students.sort((a, b) => String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true }) || a.firstName.localeCompare(b.firstName));
}

/** Mark sheets this teacher can fill: one per subject they teach in an exam's classes. */
async function mySheets(ctx, { academicYear } = {}) {
  const tenantId = tenantOf(ctx);
  const subjFilter = { rootAccountId: tenantId };
  if (!isOffice(ctx)) subjFilter.teacherId = ctx.actorId;
  const subjects = await ClassSubject.find(subjFilter).lean();
  const classes = await ClassGroup.find({ rootAccountId: tenantId, _id: { $in: subjects.map((s) => s.classGroupId) }, ...(academicYear ? { academicYear } : {}) }).lean();
  const byClass = new Map(classes.map((c) => [String(c._id), c]));
  const exams = await Exam.find({ rootAccountId: tenantId, status: { $in: ['marks_open', 'locked', 'published'] }, ...(academicYear ? { academicYear } : {}) }).lean();
  const counts = await ExamMark.aggregate([
    { $match: { rootAccountId: tenantId, examId: { $in: exams.map((e) => e._id) }, classSubjectId: { $in: subjects.map((s) => s._id) } } },
    { $group: { _id: { e: '$examId', s: '$classSubjectId' }, n: { $sum: 1 } } },
  ]);
  const n = new Map(counts.map((c) => [`${c._id.e}|${c._id.s}`, c.n]));
  const out = [];
  for (const e of exams) {
    for (const s of subjects) {
      const c = byClass.get(String(s.classGroupId));
      if (!c || c.academicYear !== e.academicYear || !e.classLevels.includes(c.classLevel)) continue;
      out.push({ examId: e._id, examName: e.name, status: e.status, classSubjectId: s._id, subject: s.subject, classLabel: label(c), entered: n.get(`${e._id}|${s._id}`) || 0, studentCount: await StudentRecord.countDocuments({ rootAccountId: tenantId, status: 'enrolled', classLevel: c.classLevel, section: c.section }) });
    }
  }
  return out;
}

async function sheetContext(ctx, examId, classSubjectId, { write } = {}) {
  const tenantId = tenantOf(ctx);
  const exam = await Exam.findOne({ rootAccountId: tenantId, _id: oid(examId, 'exam') }).lean();
  if (!exam) throw httpError(404, 'Exam not found');
  const subject = await ClassSubject.findOne({ rootAccountId: tenantId, _id: oid(classSubjectId, 'subject') }).lean();
  if (!subject) throw httpError(404, 'Subject not found');
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, _id: subject.classGroupId }).lean();
  if (!cls || !exam.classLevels.includes(cls.classLevel) || cls.academicYear !== exam.academicYear) throw httpError(400, 'This subject is not part of that exam');
  const mine = String(subject.teacherId || '') === String(ctx.actorId);
  const ct = String(cls.classTeacherId || '') === String(ctx.actorId);
  if (!isOffice(ctx) && !mine && !(ct && !write)) throw httpError(403, 'Only the subject teacher can enter these marks', 'NOT_YOUR_SUBJECT');
  if (!isOffice(ctx) && exam.status === 'draft') throw httpError(404, 'Exam not found');
  return { tenantId, exam, subject, cls };
}

async function getSheet(ctx, examId, classSubjectId) {
  const { tenantId, exam, subject, cls } = await sheetContext(ctx, examId, classSubjectId);
  const students = await rosterOf(tenantId, cls);
  const marks = await ExamMark.find({ rootAccountId: tenantId, examId: exam._id, classSubjectId: subject._id }).lean();
  const byStudent = new Map(marks.map((m) => [String(m.studentId), m]));
  return {
    exam: { _id: exam._id, name: exam.name, status: exam.status, components: exam.components },
    subject: subject.subject,
    classLabel: label(cls),
    editable: exam.status === 'marks_open',
    rows: students.map((s) => {
      const m = byStudent.get(String(s._id));
      return { student: s, marks: m ? Object.fromEntries(Object.entries(m.marks || {})) : {}, absent: Boolean(m?.absent), total: m?.total ?? null, remark: m?.remark || '' };
    }),
  };
}

async function saveSheet(ctx, examId, classSubjectId, { rows = [] } = {}) {
  const { tenantId, exam, subject, cls } = await sheetContext(ctx, examId, classSubjectId, { write: true });
  if (exam.status !== 'marks_open') throw httpError(409, 'Marks entry is closed for this exam', 'MARKS_CLOSED');
  const roster = new Set((await rosterOf(tenantId, cls)).map((s) => String(s._id)));
  const maxTotal = exam.components.reduce((a, c) => a + c.maxMarks, 0);
  const ops = [];
  for (const r of rows) {
    const sid = String(r.studentId || '');
    if (!roster.has(sid)) throw httpError(400, 'A student in the sheet is not in this class');
    const marks = {};
    if (!r.absent) {
      for (const c of exam.components) {
        const v = r.marks?.[c.key];
        if (v === undefined || v === null || v === '') continue;
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > c.maxMarks) throw httpError(400, `${c.label} must be between 0 and ${c.maxMarks}`);
        marks[c.key] = Math.round(n * 100) / 100;
      }
    }
    const total = Object.values(marks).reduce((a, b) => a + b, 0);
    ops.push({
      updateOne: {
        filter: { rootAccountId: tenantId, examId: exam._id, classSubjectId: subject._id, studentId: oid(sid) },
        update: {
          $set: { marks, absent: Boolean(r.absent), total, maxTotal, remark: String(r.remark || '').slice(0, 300), enteredBy: ctx.actorId, subject: subject.subject, classGroupId: cls._id },
          $setOnInsert: { rootAccountId: tenantId, accountId: tenantId },
        },
        upsert: true,
      },
    });
  }
  if (ops.length) await ExamMark.bulkWrite(ops, { ordered: true });
  await audit(ctx, tenantId, 'sis.exam_marks', exam._id, 'sis.exams.marks_saved', { after: { subject: subject.subject, class: label(cls), rows: ops.length } });
  return getSheet(ctx, examId, classSubjectId);
}

/** How far marks entry has got, per class and subject, for the Office. */
async function progress(ctx, examId) {
  const tenantId = tenantOf(ctx);
  const exam = await Exam.findOne({ rootAccountId: tenantId, _id: oid(examId, 'exam') }).lean();
  if (!exam) throw httpError(404, 'Exam not found');
  const classes = await ClassGroup.find({ rootAccountId: tenantId, academicYear: exam.academicYear, classLevel: { $in: exam.classLevels } }).lean();
  const subjects = await ClassSubject.find({ rootAccountId: tenantId, classGroupId: { $in: classes.map((c) => c._id) } }).lean();
  const counts = await ExamMark.aggregate([{ $match: { rootAccountId: tenantId, examId: exam._id } }, { $group: { _id: '$classSubjectId', n: { $sum: 1 } } }]);
  const n = new Map(counts.map((c) => [String(c._id), c.n]));
  const User = require('../../models/user.model');
  const teachers = await User.find({ _id: { $in: subjects.map((s) => s.teacherId).filter(Boolean) }, rootAccountId: tenantId }).select('firstName lastName').setOptions({ skipTenantScope: true }).lean();
  const tName = new Map(teachers.map((t) => [String(t._id), `${t.firstName} ${t.lastName || ''}`.trim()]));
  const rows = [];
  for (const c of classes) {
    const size = await StudentRecord.countDocuments({ rootAccountId: tenantId, status: 'enrolled', classLevel: c.classLevel, section: c.section });
    for (const s of subjects.filter((x) => String(x.classGroupId) === String(c._id))) {
      rows.push({ classSubjectId: s._id, classLabel: label(c), subject: s.subject, teacher: tName.get(String(s.teacherId)) || '', entered: n.get(String(s._id)) || 0, students: size });
    }
  }
  return { exam, rows: rows.sort((a, b) => a.classLabel.localeCompare(b.classLabel, undefined, { numeric: true }) || a.subject.localeCompare(b.subject)) };
}

// ——— Class teacher's term record ———

async function assertClassTeacherOf(ctx, tenantId, studentId) {
  const s = await StudentRecord.findOne({ rootAccountId: tenantId, _id: studentId }).select('classLevel section').lean();
  if (!s) throw httpError(404, 'Student not found');
  if (isOffice(ctx)) return s;
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, classLevel: s.classLevel, section: s.section, classTeacherId: ctx.actorId }).lean();
  if (!cls) throw httpError(403, 'Only the class teacher can fill this in', 'NOT_YOUR_CLASS');
  return s;
}

async function classAssessments(ctx, classGroupId, { academicYear, term } = {}) {
  const tenantId = tenantOf(ctx);
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, _id: oid(classGroupId, 'class') }).lean();
  if (!cls) throw httpError(404, 'Class not found');
  if (!isOffice(ctx) && String(cls.classTeacherId || '') !== String(ctx.actorId)) throw httpError(403, 'Only the class teacher can fill this in', 'NOT_YOUR_CLASS');
  const students = await rosterOf(tenantId, cls);
  const rows = await TermAssessment.find({ rootAccountId: tenantId, academicYear: academicYear || cls.academicYear, term: term || 'Term 1', studentId: { $in: students.map((s) => s._id) } }).lean();
  const by = new Map(rows.map((r) => [String(r.studentId), r]));
  const settings = await settingsFor(tenantId);
  return {
    class: { _id: cls._id, label: label(cls), academicYear: cls.academicYear },
    areas: settings.coScholasticAreas,
    domains: settings.hpcDomains,
    levels: HPC_LEVELS,
    rows: students.map((s) => {
      const r = by.get(String(s._id));
      return { student: s, record: r ? { ...r, coScholastic: Object.fromEntries(Object.entries(r.coScholastic || {})), holistic: Object.fromEntries(Object.entries(r.holistic || {})) } : null };
    }),
  };
}

async function saveAssessment(ctx, studentId, body = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(studentId, 'student');
  await assertClassTeacherOf(ctx, tenantId, sid);
  if (!body.academicYear || !body.term) throw httpError(400, 'Year and term are needed');
  const settings = await settingsFor(tenantId);
  const set = { updatedBy: ctx.actorId };
  if (body.coScholastic) {
    for (const [k, v] of Object.entries(body.coScholastic)) {
      if (!settings.coScholasticAreas.includes(k)) throw httpError(400, `Unknown area: ${k}`);
      if (v && !['A', 'B', 'C'].includes(v)) throw httpError(400, 'Co-scholastic grades are A, B or C');
    }
    set.coScholastic = Object.fromEntries(Object.entries(body.coScholastic).filter(([, v]) => v));
  }
  if (body.holistic) {
    for (const [k, v] of Object.entries(body.holistic)) {
      if (!settings.hpcDomains.includes(k)) throw httpError(400, `Unknown area: ${k}`);
      if (v && !HPC_LEVELS.includes(v)) throw httpError(400, 'Choose beginner, progressing, proficient or advanced');
    }
    set.holistic = Object.fromEntries(Object.entries(body.holistic).filter(([, v]) => v));
  }
  for (const k of ['teacherRemarks', 'strengths', 'interests', 'selfReflection', 'parentFeedback']) if (body[k] !== undefined) set[k] = String(body[k]);
  for (const k of ['heightCm', 'weightKg']) if (body[k] !== undefined) set[k] = body[k] === '' || body[k] === null ? null : Number(body[k]);
  const doc = await TermAssessment.findOneAndUpdate(
    { rootAccountId: tenantId, academicYear: String(body.academicYear), term: String(body.term), studentId: sid },
    { $set: set, $setOnInsert: { rootAccountId: tenantId, accountId: tenantId } },
    { upsert: true, returnDocument: 'after', runValidators: true }
  ).lean();
  return doc;
}

// ——— Report cards ———

/**
 * Build one student's report card for a year. Parents (forParent) see only published exams,
 * and nothing while a fee hold is on (when the school chose that).
 */
async function reportCard(ctx, studentId, { academicYear, forParent } = {}) {
  const tenantId = tenantOf(ctx);
  const sid = oid(studentId, 'student');
  const student = await StudentRecord.findOne({ rootAccountId: tenantId, _id: sid }).select('-medical').lean();
  if (!student) throw httpError(404, 'Student not found');
  const settings = await settingsFor(tenantId);
  if (forParent && settings.respectFeeHold) {
    const fees = require('./fees.service');
    const hold = await fees.holdStatus(tenantId, sid);
    if (hold.onHold) throw httpError(423, 'The report card is held by the school office. Please contact the office.', 'FEE_HOLD');
  }
  const visible = forParent ? 'published' : { $in: ['marks_open', 'locked', 'published'] };
  let year = academicYear;
  let promo = year ? await PromotionRecord.findOne({ rootAccountId: tenantId, academicYear: year, studentId: sid }).lean() : null;
  if (!year) {
    // The class the student is in now. Right after promotion that class may have no exams yet,
    // so show the year just finished (with its promotion result) instead of an empty card.
    const current = await ClassGroup.findOne({ rootAccountId: tenantId, classLevel: student.classLevel, section: String(student.section || '').toUpperCase(), active: { $ne: false } })
      .sort({ academicYear: -1 })
      .lean();
    year = current?.academicYear;
    const hasExams = year ? await Exam.exists({ rootAccountId: tenantId, academicYear: year, classLevels: student.classLevel, status: visible }) : false;
    if (!hasExams) {
      const last = await PromotionRecord.findOne({ rootAccountId: tenantId, studentId: sid }).sort({ academicYear: -1 }).lean();
      if (last) {
        year = last.academicYear;
        promo = last;
      }
    }
  }
  const classLevel = promo?.fromClass || student.classLevel;
  const section = String((promo ? promo.fromSection : student.section) || '').toUpperCase();
  const examFilter = { rootAccountId: tenantId, academicYear: year, classLevels: classLevel, status: visible };
  const exams = await Exam.find(examFilter).sort({ createdAt: 1 }).lean();
  const marks = await ExamMark.find({ rootAccountId: tenantId, studentId: sid, examId: { $in: exams.map((e) => e._id) } }).lean();

  const terms = [...new Set(exams.map((e) => e.term))];
  const subjects = [...new Set(marks.map((m) => m.subject))].sort();
  const mk = new Map(marks.map((m) => [`${m.examId}|${m.subject}`, m]));
  const rows = subjects.map((subject) => {
    const termResults = terms.map((term) => {
      const inTerm = exams.filter((e) => e.term === term);
      let wsum = 0;
      let acc = 0;
      const cells = inTerm.map((e) => {
        const m = mk.get(`${e._id}|${subject}`);
        const max = e.components.reduce((a, c) => a + c.maxMarks, 0);
        if (m) {
          const pct = (m.total / (m.maxTotal || max)) * 100;
          acc += pct * e.weight;
          wsum += e.weight;
        }
        return { examId: e._id, exam: e.name, marks: m ? Object.fromEntries(Object.entries(m.marks || {})) : null, total: m ? m.total : null, max, absent: Boolean(m?.absent) };
      });
      const pct = wsum ? round1(acc / wsum) : null;
      return { term, cells, percent: pct, grade: gradeFor(pct, settings.scale) };
    });
    const done = termResults.filter((t) => t.percent !== null);
    const percent = done.length ? round1(done.reduce((a, t) => a + t.percent, 0) / done.length) : null;
    return { subject, terms: termResults, percent, grade: gradeFor(percent, settings.scale), passed: percent === null ? null : percent >= settings.passPercent };
  });
  const graded = rows.filter((r) => r.percent !== null);
  const overall = graded.length ? round1(graded.reduce((a, r) => a + r.percent, 0) / graded.length) : null;
  const failed = graded.filter((r) => !r.passed).length;
  const result = !graded.length ? null : failed === 0 ? 'pass' : failed <= settings.compartmentSubjects ? 'compartment' : 'needs_improvement';
  const cut = { distinction: 75, first: 60, second: 45, ...(settings.divisions || {}) };
  const division =
    overall === null
      ? ''
      : overall >= cut.distinction
        ? 'Distinction'
        : overall >= cut.first
          ? 'First division'
          : overall >= cut.second
            ? 'Second division'
            : overall >= settings.passPercent
              ? 'Third division'
              : '';

  const assessments = await TermAssessment.find({ rootAccountId: tenantId, academicYear: year, studentId: sid }).lean();
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, academicYear: year, classLevel, section }).lean();
  // Every register of that year the student is on, so a section change mid-year keeps the days from the old section.
  const yearClassIds = year ? await ClassGroup.find({ rootAccountId: tenantId, academicYear: year }).distinct('_id') : [];
  const att = yearClassIds.length
    ? await DailyAttendance.find({ rootAccountId: tenantId, classGroupId: { $in: yearClassIds }, period: -1, 'entries.studentId': sid }).select('entries').lean()
    : [];
  const attendance = summarise(att.map((r) => r.entries.find((e) => String(e.studentId) === String(sid)).status));

  let rank = null;
  if (settings.showRank && cls && overall !== null && !forParent) {
    const peers = await ExamMark.aggregate([
      { $match: { rootAccountId: tenantId, classGroupId: cls._id, examId: { $in: exams.map((e) => e._id) } } },
      { $group: { _id: '$studentId', got: { $sum: '$total' }, max: { $sum: '$maxTotal' } } },
    ]);
    const mine = peers.find((p) => String(p._id) === String(sid));
    if (mine) rank = 1 + peers.filter((p) => p.got / (p.max || 1) > mine.got / (mine.max || 1)).length;
  }
  const Account = require('../../models/account.model');
  const school = (await Account.findById(tenantId).select('name').lean())?.name || '';
  return {
    school,
    format: settings.format,
    academicYear: year,
    student: { _id: student._id, firstName: student.firstName, middleName: student.middleName, lastName: student.lastName, admissionNumber: student.admissionNumber, rollNumber: student.rollNumber, dateOfBirth: student.dateOfBirth, classLevel, section },
    classTeacherId: cls?.classTeacherId || null,
    terms,
    exams: exams.map((e) => ({ _id: e._id, name: e.name, term: e.term, components: e.components, status: e.status })),
    rows,
    overall: { percent: overall, grade: gradeFor(overall, settings.scale), result, division, failedSubjects: failed, rank },
    attendance,
    assessments: assessments.map((a) => ({ ...a, coScholastic: Object.fromEntries(Object.entries(a.coScholastic || {})), holistic: Object.fromEntries(Object.entries(a.holistic || {})) })),
    areas: settings.coScholasticAreas,
    domains: settings.hpcDomains,
    scale: settings.scale,
    passPercent: settings.passPercent,
    principalName: settings.principalName,
    promotion: promo ? { result: promo.result, toClass: promo.toClass, toSection: promo.toSection } : null,
  };
}

/** Staff view of a report card: the Office, or the student's class teacher. */
async function reportCardForStaff(ctx, studentId, query = {}) {
  const tenantId = tenantOf(ctx);
  if (!isOffice(ctx)) await assertClassTeacherOf(ctx, tenantId, oid(studentId, 'student'));
  return reportCard(ctx, studentId, query);
}

/** Results for a whole class: each student's overall percent and suggested result. */
async function classResults(ctx, classGroupId) {
  const tenantId = tenantOf(ctx);
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, _id: oid(classGroupId, 'class') }).lean();
  if (!cls) throw httpError(404, 'Class not found');
  if (!isOffice(ctx) && String(cls.classTeacherId || '') !== String(ctx.actorId)) throw httpError(403, 'Only the class teacher or the Office can see class results');
  const students = await rosterOf(tenantId, cls);
  const out = [];
  for (const s of students) {
    const rc = await reportCard(ctx, s._id, { academicYear: cls.academicYear });
    out.push({ student: s, percent: rc.overall.percent, grade: rc.overall.grade, result: rc.overall.result, failedSubjects: rc.overall.failedSubjects, attendance: rc.attendance.percent });
  }
  return { class: { _id: cls._id, label: label(cls), academicYear: cls.academicYear }, rows: out };
}

// ——— Promotion ———

const PRE_PRIMARY = ['Nursery', 'LKG', 'UKG'];

function nextClass(c, finalClass = '12') {
  const i = PRE_PRIMARY.findIndex((x) => x.toLowerCase() === String(c).toLowerCase());
  if (i >= 0) return i < PRE_PRIMARY.length - 1 ? PRE_PRIMARY[i + 1] : '1';
  const n = Number(c);
  if (!Number.isFinite(n)) return '';
  if (String(n) === String(finalClass)) return null;
  return String(n + 1);
}

function nextYear(y) {
  const [a] = String(y).split('-');
  const n = Number(a) + 1;
  return `${n}-${String((n + 1) % 100).padStart(2, '0')}`;
}

async function promotionPreview(ctx, classGroupId, { finalClass = '12' } = {}) {
  const res = await classResults(ctx, classGroupId);
  const tenantId = tenantOf(ctx);
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, _id: res.class._id }).lean();
  const to = nextClass(cls.classLevel, finalClass);
  const done = await PromotionRecord.find({ rootAccountId: tenantId, academicYear: cls.academicYear, studentId: { $in: res.rows.map((r) => r.student._id) } }).lean();
  const doneBy = new Map(done.map((d) => [String(d.studentId), d]));
  return {
    ...res,
    nextYear: nextYear(cls.academicYear),
    rows: res.rows.map((r) => ({
      ...r,
      suggested: to === null ? 'graduated' : r.result === 'needs_improvement' ? 'detained' : r.result === 'compartment' ? 'compartment' : 'promoted',
      toClass: to === null ? '' : r.result === 'needs_improvement' ? cls.classLevel : to,
      toSection: cls.section,
      done: doneBy.get(String(r.student._id)) || null,
    })),
  };
}

/** Move students to their next class (or keep them, or mark them passed out). Office only. */
async function promote(ctx, classGroupId, { moves = [] } = {}) {
  const tenantId = tenantOf(ctx);
  const cls = await ClassGroup.findOne({ rootAccountId: tenantId, _id: oid(classGroupId, 'class') }).lean();
  if (!cls) throw httpError(404, 'Class not found');
  const roster = new Map((await rosterOf(tenantId, cls)).map((s) => [String(s._id), s]));
  let moved = 0;
  for (const m of moves) {
    const sid = String(m.studentId || '');
    if (!roster.has(sid)) throw httpError(400, 'A student in the list is not in this class');
    if (!['promoted', 'detained', 'compartment', 'graduated'].includes(m.result)) throw httpError(400, 'Choose promoted, detained, compartment or graduated');
    if (await PromotionRecord.exists({ rootAccountId: tenantId, academicYear: cls.academicYear, studentId: oid(sid) })) continue;
    const toClass = m.result === 'graduated' ? '' : m.result === 'detained' ? cls.classLevel : String(m.toClass || nextClass(cls.classLevel) || '');
    if (m.result !== 'graduated' && !toClass) throw httpError(400, 'Choose the class each student moves to');
    const toSection = m.result === 'graduated' ? '' : String(m.toSection ?? cls.section);
    const set = m.result === 'graduated' ? { status: 'alumni', leftDate: new Date() } : { classLevel: toClass, section: String(toSection).toUpperCase(), classYear: nextYear(cls.academicYear), rollNumber: '' };
    // The promotion record and the move happen together, so a student is never half moved.
    // A compartment student moves up but keeps the record of the supplementary exam due.
    await withTransaction(async (session) => {
      await PromotionRecord.create(
        [
          {
            academicYear: cls.academicYear,
            studentId: oid(sid),
            fromClass: cls.classLevel,
            fromSection: cls.section,
            fromRollNumber: roster.get(sid).rollNumber || '',
            toClass,
            toSection: set.section ?? toSection,
            result: m.result,
            percent: m.percent ?? null,
            note: m.note,
            decidedBy: ctx.actorId,
            rootAccountId: tenantId,
            accountId: tenantId,
          },
        ],
        { session }
      );
      await StudentRecord.updateOne({ rootAccountId: tenantId, _id: oid(sid) }, { $set: set }, { session });
    });
    moved += 1;
  }
  // This year's courses end as completed, and next year's begin once they are linked to the new class.
  const courses = require('./courseEnrollment.service');
  await courses.syncStudents({ tenantId, studentIds: moves.map((m) => oid(m.studentId)), actorId: ctx.actorId });
  await audit(ctx, tenantId, 'sis.class', cls._id, 'sis.exams.promoted', { after: { class: label(cls), moved } });
  return { moved };
}

module.exports = {
  getSettings,
  saveSettings,
  listExams,
  saveExam,
  setStatus,
  dateSheet,
  mySheets,
  getSheet,
  saveSheet,
  progress,
  classAssessments,
  saveAssessment,
  reportCard,
  reportCardForStaff,
  classResults,
  promotionPreview,
  promote,
  nextClass,
  nextYear,
  gradeFor,
};
