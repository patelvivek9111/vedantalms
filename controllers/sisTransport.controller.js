const t = require('../services/sis/transport.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user?._id, user: req.user, ip: req.ip, requestId: req.requestId };
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      res.status(created ? 201 : 200).json({ success: true, data: await fn(req, ctxFrom(req)) });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      console.error('Transport request failed:', req.originalUrl.replace(/\/track\/[^/]+/, '/track/…'), err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.routes = handle((req, ctx) => t.listRoutes(ctx));
exports.createRoute = handle((req, ctx) => t.saveRoute(ctx, null, req.body), { created: true });
exports.updateRoute = handle((req, ctx) => t.saveRoute(ctx, req.params.id, req.body));
exports.rotateToken = handle((req, ctx) => t.rotateToken(ctx, req.params.id));
exports.roster = handle((req, ctx) => t.roster(ctx, req.params.id));
exports.allocate = handle((req, ctx) => t.allocate(ctx, req.body), { created: true });
exports.unallocate = handle((req, ctx) => t.unallocate(ctx, req.params.id));
exports.unseated = handle((req, ctx) => t.unseated(ctx, req.query));
exports.parentTransport = handle((req, ctx) => t.parentTransport(ctx, req.params.studentId));

// Tracking link: no login, the token is the key.
exports.trackerView = handle((req) => t.trackerView(req.params.token));
exports.startTrip = handle((req) => t.startTrip(req.params.token, req.body));
exports.endTrip = handle((req) => t.endTrip(req.params.token));
exports.position = handle((req) => t.postPosition(req.params.token, req.body));
exports.mark = handle((req) => t.markStudent(req.params.token, req.body));
