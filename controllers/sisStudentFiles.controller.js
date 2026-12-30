const svc = require('../services/sis/studentFiles.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const { streamAssetToResponse } = require('./file.controller');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, user: req.user, ip: req.ip, requestId: req.requestId };
}
function fail(res, req, err) {
  if (err.status || err.statusCode) return res.status(err.status || err.statusCode).json({ success: false, message: err.message, code: err.code });
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
  console.error('Student files request failed:', req.originalUrl, err.message);
  return res.status(500).json({ success: false, message: 'Something went wrong' });
}
function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      res.status(created ? 201 : 200).json({ success: true, data: await fn(req, ctxFrom(req)) });
    } catch (err) {
      fail(res, req, err);
    }
  };
}
function stream(fn, { download }) {
  return async (req, res) => {
    try {
      const asset = await fn(req, ctxFrom(req));
      res.setHeader('Cache-Control', 'private, no-store');
      await streamAssetToResponse(req, res, asset, { download, allowRedirect: true });
    } catch (err) {
      if (!res.headersSent) fail(res, req, err);
    }
  };
}

exports.documents = handle((req, ctx) => svc.listDocuments(ctx, req.params.id));
exports.addDocument = handle((req, ctx) => svc.addDocument(ctx, req.params.id, req.body, req.file || null), { created: true });
exports.updateDocument = handle((req, ctx) => svc.updateDocument(ctx, req.params.docId, req.body));
exports.removeDocument = handle((req, ctx) => svc.removeDocument(ctx, req.params.docId));
exports.documentFile = stream((req, ctx) => svc.documentFile(ctx, req.params.docId), { download: false });
exports.setPhoto = handle((req, ctx) => svc.setPhoto(ctx, req.params.id, req.file || null));
exports.removePhoto = handle((req, ctx) => svc.removePhoto(ctx, req.params.id));
exports.photo = stream((req, ctx) => svc.photoFile(ctx, req.params.id), { download: false });
exports.history = handle((req, ctx) => svc.history(ctx, req.params.id, req.query));
exports.siblings = handle((req, ctx) => svc.siblings(ctx, req.params.id));
