const w = require('../services/sis/webhooks.service');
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
      console.error('Webhook request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.events = handle(() => w.eventList());
exports.list = handle((req, ctx) => w.listEndpoints(ctx));
exports.create = handle((req, ctx) => w.createEndpoint(ctx, req.body), { created: true });
exports.update = handle((req, ctx) => w.updateEndpoint(ctx, req.params.id, req.body));
exports.remove = handle((req, ctx) => w.deleteEndpoint(ctx, req.params.id));
exports.rotate = handle((req, ctx) => w.rotateSecret(ctx, req.params.id));
exports.test = handle((req, ctx) => w.testEndpoint(ctx, req.params.id));
exports.deliveries = handle((req, ctx) => w.deliveries(ctx, req.params.id));

const oneRoster = require('../services/sis/oneRoster.service');
const yes = (v) => v === '1' || v === 'true' || v === true;
exports.oneRoster = async (req, res) => {
  try {
    const { year, buffer } = await oneRoster.exportZip(ctxFrom(req), { academicYear: req.query.academicYear, guardians: yes(req.query.guardians), contact: yes(req.query.contact) });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="oneroster-${String(year).replace(/[^\w-]/g, '')}.zip"`);
    res.send(buffer);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, message: err.message });
    console.error('OneRoster export failed:', err.message);
    return res.status(500).json({ success: false, message: 'Something went wrong' });
  }
};
