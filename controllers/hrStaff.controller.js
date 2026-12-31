const s = require('../services/hr/staff.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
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
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      console.error('HR request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.settings = handle((req, ctx) => s.getSettings(ctx));
exports.saveSettings = handle((req, ctx) => s.saveSettings(ctx, req.body));
exports.list = handle((req, ctx) => s.listStaff(ctx, req.query));
exports.get = handle((req, ctx) => s.getStaff(ctx, req.params.id));
exports.create = handle((req, ctx) => s.createStaff(ctx, req.body), { created: true });
exports.update = handle((req, ctx) => s.updateStaff(ctx, req.params.id, req.body));
exports.setDocument = handle((req, ctx) => s.setDocument(ctx, req.params.id, req.body));
exports.addMissing = handle((req, ctx) => s.addMissingFromLogins(ctx));
exports.register = handle((req, ctx) => s.register(ctx, req.query));
exports.saveRegister = handle((req, ctx) => s.saveRegister(ctx, req.body));
exports.staffMonth = handle((req, ctx) => s.staffMonth(ctx, req.params.id, req.query.month));
exports.leave = handle((req, ctx) => s.listLeave(ctx, req.query));
exports.requestLeave = handle((req, ctx) => s.requestLeave(ctx, req.body), { created: true });
exports.decideLeave = handle((req, ctx) => s.decideLeave(ctx, req.params.id, req.body));
exports.me = handle((req, ctx) => s.myOverview(ctx, req.query));
exports.startAppraisals = handle((req, ctx) => s.startAppraisals(ctx, req.body));
exports.appraisals = handle((req, ctx) => s.listAppraisals(ctx, req.query));
exports.saveAppraisal = handle((req, ctx) => s.saveAppraisal(ctx, req.params.id, req.body));
