const college = require('../services/sis/college.service');
const exams = require('../services/sis/uniExams.service');
const semesterEnd = require('../services/sis/semesterEnd.service');
const Program = require('../models/program.model');
const AcademicTerm = require('../models/academicTerm.model');
const UniExam = require('../models/sis/uniExam.model');
const ExamForm = require('../models/sis/examForm.model');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, user: req.user, ip: req.ip, requestId: req.requestId };
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      res.status(created ? 201 : 200).json({ success: true, data: await fn(req, ctxFrom(req)) });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: err.message });
      if (err.code === 11000) return res.status(409).json({ success: false, message: 'That already exists' });
      console.error('College request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.catalog = handle((req, ctx) => college.catalog(ctx, req.query));
exports.createCourse = handle((req, ctx) => college.saveCourse(ctx, null, req.body), { created: true });
exports.updateCourse = handle((req, ctx) => college.saveCourse(ctx, req.params.id, req.body));
exports.programs = handle((req, ctx) => college.programs(ctx));
exports.structure = handle((req, ctx) => college.getStructure(ctx, req.params.programId));
exports.saveStructure = handle((req, ctx) => college.saveStructure(ctx, req.params.programId, req.body));

exports.registration = handle((req, ctx) => college.registrationView(ctx, req.params.studentId, req.params.termId));
exports.changeRegistration = handle((req, ctx) => college.changeRegistration(ctx, req.params.studentId, req.params.termId, req.body));
exports.submitRegistration = handle((req, ctx) => college.submitRegistration(ctx, req.params.studentId, req.params.termId));
exports.approveRegistration = handle((req, ctx) => college.approveRegistration(ctx, req.params.id));
exports.enrollRegistration = handle((req, ctx) => college.enrollRegistration(ctx, req.params.id));
exports.termRegistrations = handle((req, ctx) => college.termRegistrations(ctx, req.params.termId, req.query));
exports.audit = handle((req, ctx) => college.degreeAudit(ctx, req.params.studentId, { whatIf: (req.body && req.body.whatIf) || [] }));

exports.exams = handle((req, ctx) => exams.listExams(ctx, req.query));
exports.createExam = handle((req, ctx) => exams.saveExam(ctx, null, req.body), { created: true });
exports.updateExam = handle((req, ctx) => exams.saveExam(ctx, req.params.id, req.body));
exports.examStatus = handle((req, ctx) => exams.setStatus(ctx, req.params.id, req.body));
exports.forms = handle((req, ctx) => exams.listForms(ctx, req.params.id, req.query));
exports.formPreview = handle((req, ctx) => exams.formPreview(ctx, req.params.id, req.params.studentId));
exports.submitForm = handle((req, ctx) => exams.submitForm(ctx, req.params.id, req.params.studentId, req.body), { created: true });
exports.decideForm = handle((req, ctx) => exams.decideForm(ctx, req.params.formId, req.body));
exports.hallTicket = handle((req, ctx) => exams.hallTicket(ctx, req.params.formId));
exports.seating = handle((req, ctx) => exams.planSeating(ctx, req.params.id));
exports.marks = handle((req, ctx) => exams.marksSheet(ctx, req.params.id, req.params.courseCode));
exports.saveMarks = handle((req, ctx) => exams.saveMarks(ctx, req.params.id, req.params.courseCode, req.body));
exports.moderate = handle((req, ctx) => exams.moderate(ctx, req.params.id, req.body));
exports.examResults = handle((req, ctx) => exams.examResults(ctx, req.params.id));
exports.studentResults = handle((req, ctx) => exams.studentResults(ctx, req.params.studentId));
exports.abc = handle((req, ctx) => exams.abcExport(ctx, req.params.id));
exports.abcUploaded = handle((req, ctx) => exams.markAbcUploaded(ctx, req.params.id));
exports.nad = handle((req, ctx) => exams.nadExport(ctx, req.params.id));

exports.semesterEnd = handle((req, ctx) => semesterEnd.overview(ctx, req.query));
exports.semesterGroup = handle((req, ctx) => semesterEnd.group(ctx, req.params.termId, req.params.programId, req.params.semester));
exports.decideSemester = handle((req, ctx) => semesterEnd.decide(ctx, req.params.termId, req.params.programId, req.params.semester, req.body));
exports.undoSemester = handle((req, ctx) => semesterEnd.undo(ctx, req.params.termId, req.params.studentId));
exports.placeStudents = handle((req, ctx) => semesterEnd.place(ctx, req.body));

/** A student's own starting point: their record, open terms and exams, and their forms. */
exports.me = handle(async (req, ctx) => {
  const s = await college.myStudentRecord(ctx);
  const terms = await AcademicTerm.find({ rootAccountId: ctx.tenantId, status: { $ne: 'archived' } }).select('name code enrollmentOpenDate enrollmentCloseDate startDate endDate status').sort({ startDate: -1 }).limit(6).lean();
  const ex = await UniExam.find({ rootAccountId: ctx.tenantId, status: { $ne: 'draft' } }).select('name kind status termId formOpens formCloses').sort({ createdAt: -1 }).limit(10).lean();
  const forms = await ExamForm.find({ rootAccountId: ctx.tenantId, studentId: s._id }).select('examId status hallTicketNumber').lean();
  const program = s.programId ? await Program.findOne({ rootAccountId: ctx.tenantId, _id: s.programId }).select('code name').lean() : null;
  return { studentId: s._id, program, name: [s.firstName, s.lastName].filter(Boolean).join(' '), semester: s.college?.semester || 0, terms, exams: ex, forms };
});

/** Courses a teacher teaches (from their sections), for picking a marks sheet. */
exports.myCourses = handle(async (req, ctx) => {
  const CourseSection = require('../models/courseSection.model');
  const CourseOffering = require('../models/courseOffering.model');
  const sections = await CourseSection.find({ rootAccountId: ctx.tenantId, instructorId: ctx.actorId }).select('offeringId academicTermId').lean();
  const offs = await CourseOffering.find({ rootAccountId: ctx.tenantId, _id: { $in: sections.map((x) => x.offeringId) } }).select('courseCode title credits').lean();
  return offs.map((o) => ({ ...o, termIds: sections.filter((x) => String(x.offeringId) === String(o._id)).map((x) => x.academicTermId) }));
});
