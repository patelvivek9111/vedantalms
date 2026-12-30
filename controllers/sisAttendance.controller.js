const attendance = require('../services/sis/attendance.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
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
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      console.error('SIS attendance request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.myClasses = handle((req, ctx) => attendance.myClasses(ctx));
exports.getRegister = handle((req, ctx) => attendance.getRegister(ctx, req.params.id, req.query));
exports.saveRegister = handle((req, ctx) => attendance.saveRegister(ctx, req.params.id, req.body));
exports.classMonth = handle((req, ctx) => attendance.classMonth(ctx, req.params.id, req.query));
exports.studentSummary = handle((req, ctx) => attendance.studentSummary(ctx, req.params.studentId, req.query));
exports.schoolDay = handle((req, ctx) => attendance.schoolDay(ctx, req.query));
exports.lowAttendance = handle((req, ctx) => attendance.lowAttendance(ctx, req.query));
exports.requestLeave = handle((req, ctx) => attendance.requestLeave(ctx, req.body), { created: true });
exports.listLeave = handle((req, ctx) => attendance.listLeave(ctx, req.query));
exports.decideLeave = handle((req, ctx) => attendance.decideLeave(ctx, req.params.id, req.body));
