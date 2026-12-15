const exams = require('../services/sis/exams.service');
const parent = require('../services/sis/parentApp.service');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, user: req.user, ip: req.ip, requestId: req.requestId };
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      const result = await fn(req, ctxFrom(req));
      res.status(created ? 201 : 200).json({ success: true, data: result });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: err.message });
      if (err.code === 11000) return res.status(409).json({ success: false, message: 'An exam with that name already exists for the year' });
      console.error('Exams request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.settings = handle((req, ctx) => exams.getSettings(ctx));
exports.saveSettings = handle((req, ctx) => exams.saveSettings(ctx, req.body));
exports.list = handle((req, ctx) => exams.listExams(ctx, req.query));
exports.create = handle((req, ctx) => exams.saveExam(ctx, null, req.body), { created: true });
exports.update = handle((req, ctx) => exams.saveExam(ctx, req.params.id, req.body));
exports.setStatus = handle((req, ctx) => exams.setStatus(ctx, req.params.id, req.body));
exports.progress = handle((req, ctx) => exams.progress(ctx, req.params.id));
exports.mySheets = handle((req, ctx) => exams.mySheets(ctx, req.query));
exports.getSheet = handle((req, ctx) => exams.getSheet(ctx, req.params.id, req.params.classSubjectId));
exports.saveSheet = handle((req, ctx) => exams.saveSheet(ctx, req.params.id, req.params.classSubjectId, req.body));
exports.classAssessments = handle((req, ctx) => exams.classAssessments(ctx, req.params.classGroupId, req.query));
exports.saveAssessment = handle((req, ctx) => exams.saveAssessment(ctx, req.params.studentId, req.body));
exports.reportCard = handle((req, ctx) => exams.reportCardForStaff(ctx, req.params.studentId, req.query));
exports.classResults = handle((req, ctx) => exams.classResults(ctx, req.params.classGroupId));
exports.promotionPreview = handle((req, ctx) => exams.promotionPreview(ctx, req.params.classGroupId, req.query));
exports.promote = handle((req, ctx) => exams.promote(ctx, req.params.classGroupId, req.body));

// Parent app
exports.parentReportCard = handle(async (req, ctx) => {
  const { student } = await parent.myChild(ctx, req.params.studentId);
  return exams.reportCard(ctx, student._id, { academicYear: req.query.academicYear, forParent: true });
});
exports.parentDateSheet = handle(async (req, ctx) => {
  const { tenantId, student } = await parent.myChild(ctx, req.params.studentId);
  return exams.dateSheet(tenantId, student.classLevel);
});
