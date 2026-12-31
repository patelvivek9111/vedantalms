const govt = require('../services/sis/govt.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, user: req.user, ip: req.ip, requestId: req.requestId };
}

function handle(fn) {
  return async (req, res) => {
    try {
      res.json({ success: true, data: await fn(req, ctxFrom(req)) });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      console.error('Government returns request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.profile = handle((req, ctx) => govt.getProfile(ctx));
exports.saveProfile = handle((req, ctx) => govt.saveProfile(ctx, req.body));
exports.udise = handle((req, ctx) => govt.udise(ctx, req.query));
exports.cbse = handle((req, ctx) => govt.cbse(ctx, req.query));
exports.apaar = handle((req, ctx) => govt.apaar(ctx, req.query));
exports.setApaar = handle((req, ctx) => govt.setApaar(ctx, req.params.studentId, req.body));
exports.importApaar = handle((req, ctx) => govt.importApaar(ctx, req.body));
