const yearEnd = require('../services/sis/yearEnd.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const leaving = require('../services/sis/leaving.service');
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
      if (err.code === 11000) return res.status(409).json({ success: false, message: 'Someone else just did this. Reload the page.', code: 'CONFLICT' });
      console.error('Year end request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.overview = handle((req, ctx) => yearEnd.overview(ctx, req.query));
exports.copyClasses = handle((req, ctx) => yearEnd.copyClasses(ctx, req.body), { created: true });
exports.classDetail = handle((req, ctx) => yearEnd.classDetail(ctx, req.params.classGroupId));
exports.decide = handle((req, ctx) => yearEnd.decide(ctx, req.params.classGroupId, req.body));
exports.undo = handle((req, ctx) => yearEnd.undo(ctx, req.params.studentId, req.body));

exports.leaving = handle((req, ctx) => leaving.summary(ctx, req.params.studentId));
exports.leavingPreview = handle((req, ctx) => leaving.preview(ctx, req.params.studentId, req.body));
exports.leave = handle((req, ctx) => leaving.close(ctx, req.params.studentId, req.body), { created: true });
exports.askAccountant = handle((req, ctx) => leaving.askAccountant(ctx, req.params.studentId));
