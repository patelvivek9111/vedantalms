const circulars = require('../services/sis/circulars.service');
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
      if (err.code === 11000) return res.status(409).json({ success: false, message: 'A template with that name already exists' });
      console.error('Circular request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.list = handle((req, ctx) => circulars.list(ctx, req.query));
exports.create = handle((req, ctx) => circulars.create(ctx, req.body), { created: true });
exports.update = handle((req, ctx) => circulars.update(ctx, req.params.id, req.body));
exports.remove = handle((req, ctx) => circulars.remove(ctx, req.params.id));
exports.preview = handle((req, ctx) => circulars.preview(ctx, req.body));
exports.send = handle((req, ctx) => circulars.send(ctx, req.params.id));
exports.report = handle((req, ctx) => circulars.report(ctx, req.params.id, req.query));
exports.inbox = handle((req, ctx) => circulars.inbox(ctx, req.query));
exports.markRead = handle((req, ctx) => circulars.markRead(ctx, req.params.id));
exports.listTemplates = handle((req, ctx) => circulars.listTemplates(ctx));
exports.createTemplate = handle((req, ctx) => circulars.saveTemplate(ctx, null, req.body), { created: true });
exports.updateTemplate = handle((req, ctx) => circulars.saveTemplate(ctx, req.params.id, req.body));
exports.deleteTemplate = handle((req, ctx) => circulars.deleteTemplate(ctx, req.params.id));
