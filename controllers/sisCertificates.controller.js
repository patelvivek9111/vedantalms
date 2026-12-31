const certs = require('../services/sis/certificates.service');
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
      console.error('Certificates request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.list = handle((req, ctx) => certs.list(ctx, req.query));
exports.get = handle((req, ctx) => certs.getOne(ctx, req.params.id));
exports.issue = handle((req, ctx) => certs.issue(ctx, req.params.studentId, req.body), { created: true });
exports.cancel = handle((req, ctx) => certs.cancel(ctx, req.params.id, req.body));
