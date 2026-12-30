const s = require('../services/sis/insights.service');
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
      console.error('Insights request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.overview = handle((req, ctx) => s.overview(ctx, req.query));
exports.fields = handle((req, ctx) => s.reportFields(ctx));
exports.run = handle((req, ctx) => s.runReport(ctx, req.body));
exports.saved = handle((req, ctx) => s.listSaved(ctx));
exports.save = handle((req, ctx) => s.saveReport(ctx, null, req.body), { created: true });
exports.update = handle((req, ctx) => s.saveReport(ctx, req.params.id, req.body));
exports.remove = handle((req, ctx) => s.deleteReport(ctx, req.params.id));
exports.csv = async (req, res) => {
  try {
    const csv = await s.reportCsv(ctxFrom(req), req.body);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="student-report.csv"');
    res.send(csv);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
    console.error('Report export failed:', err.message);
    return res.status(500).json({ success: false, message: 'Something went wrong' });
  }
};
