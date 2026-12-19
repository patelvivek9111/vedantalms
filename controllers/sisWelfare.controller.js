const w = require('../services/sis/welfare.service');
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
      console.error('Welfare request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.me = handle((req, ctx) => w.myAccess(ctx));
exports.findStudents = handle((req, ctx) => w.findStudents(ctx, req.query));
exports.pickerClasses = handle((req, ctx) => w.listPickerClasses(ctx));
exports.classStudents = handle((req, ctx) => w.listClassStudents(ctx, req.params.classGroupId));
exports.staff = handle((req, ctx) => w.welfareStaff(ctx));
exports.saveStaff = handle((req, ctx) => w.saveWelfareStaff(ctx, req.body));
exports.incidents = handle((req, ctx) => w.listIncidents(ctx, req.query));
exports.createIncident = handle((req, ctx) => w.createIncident(ctx, req.body), { created: true });
exports.updateIncident = handle((req, ctx) => w.updateIncident(ctx, req.params.id, req.body));
exports.conduct = handle((req, ctx) => w.conductSummary(ctx, req.params.studentId));
exports.notes = handle((req, ctx) => w.listNotes(ctx, req.params.studentId));
exports.createNote = handle((req, ctx) => w.createNote(ctx, req.params.studentId, req.body), { created: true });
exports.updateNote = handle((req, ctx) => w.updateNote(ctx, req.params.id, req.body));
exports.caseload = handle((req, ctx) => w.caseload(ctx));
exports.visits = handle((req, ctx) => w.listVisits(ctx, req.query));
exports.healthCard = handle((req, ctx) => w.healthCard(ctx, req.params.studentId));
exports.recordVisit = handle((req, ctx) => w.recordVisit(ctx, req.body), { created: true });
exports.earlyWarning = handle((req, ctx) => w.earlyWarning(ctx, req.query));
exports.parentConduct = handle((req, ctx) => w.parentConduct(ctx, req.params.studentId));
