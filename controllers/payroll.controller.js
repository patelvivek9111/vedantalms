const p = require('../services/payroll/payroll.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user._id, user: req.user, ip: req.ip, requestId: req.requestId };
}
function fail(res, req, err) {
  if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
  console.error('Payroll request failed:', req.originalUrl, err.message);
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
/** Files come back as JSON ({ filename, text, missing }) so the screen can warn about missing bank details or UANs. */
const file = (fn) => handle((req, ctx) => fn(ctx, req.params.id));

exports.settings = handle((req, ctx) => p.getSettings(ctx));
exports.saveSettings = handle((req, ctx) => p.saveSettings(ctx, req.body));
exports.suggest = handle((req, ctx) => p.suggestFor(ctx, Number(req.query.gross)));
exports.structures = handle((req, ctx) => p.listStructures(ctx, req.query));
exports.saveStructure = handle((req, ctx) => p.saveStructure(ctx, req.body), { created: true });
exports.runs = handle((req, ctx) => p.listRuns(ctx));
exports.startRun = handle((req, ctx) => p.startRun(ctx, req.body));
exports.run = handle((req, ctx) => p.getRun(ctx, req.params.id));
exports.adjust = handle((req, ctx) => p.adjustPayslip(ctx, req.params.id, req.body));
exports.lock = handle((req, ctx) => p.lockRun(ctx, req.params.id));
exports.paid = handle((req, ctx) => p.markPaid(ctx, req.params.id, req.body));
exports.bankFile = file(p.bankFile);
exports.pfFile = file(p.pfFile);
exports.esiFile = file(p.esiFile);
exports.registerFile = file(p.registerFile);
exports.letterhead = handle((req, ctx) => p.letterhead(ctx));
exports.mine = handle((req, ctx) => p.myPayslips(ctx));
