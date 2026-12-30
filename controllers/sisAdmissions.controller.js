const admissions = require('../services/sis/admissions.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, ip: req.ip, requestId: req.requestId };
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      const result = await fn(req, ctxFrom(req));
      res.status(created ? 201 : 200).json({ success: true, data: result });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      console.error('SIS admissions request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.listCycles = handle((req, ctx) => admissions.listCycles(ctx));
exports.createCycle = handle((req, ctx) => admissions.createCycle(ctx, req.body), { created: true });
exports.updateCycle = handle((req, ctx) => admissions.updateCycle(ctx, req.params.id, req.body));
exports.seatMatrix = handle((req, ctx) => admissions.seatMatrix(ctx, req.params.id));
exports.funnel = handle((req, ctx) => admissions.funnel(ctx, req.params.id));
exports.listApplications = async (req, res) => {
  try {
    res.json({ success: true, ...(await admissions.listApplications(ctxFrom(req), req.query)) });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Something went wrong' });
  }
};
exports.createApplication = handle((req, ctx) => admissions.createApplication(ctx, req.body), { created: true });
exports.getApplication = handle((req, ctx) => admissions.getApplication(ctx, req.params.id));
exports.updateApplication = handle((req, ctx) => admissions.updateApplication(ctx, req.params.id, req.body));
exports.setDocument = handle((req, ctx) => admissions.setDocument(ctx, req.params.id, req.body));
exports.addNote = handle((req, ctx) => admissions.addNote(ctx, req.params.id, req.body?.text));
exports.moveStage = handle((req, ctx) => admissions.moveStage(ctx, req.params.id, req.body));
exports.admitPlan = handle((req, ctx) => admissions.admitPlan(ctx, req.params.id));
exports.enroll = handle((req, ctx) => admissions.enroll(ctx, req.params.id, req.body), { created: true });
