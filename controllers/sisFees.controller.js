const fees = require('../services/sis/fees.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const gateway = require('../services/sis/feeGateway.service');
const openingDues = require('../services/sis/openingDues.service');
const parent = require('../services/sis/parentApp.service');
const StudentRecord = require('../models/sis/studentRecord.model');
const ClassGroup = require('../models/sis/classGroup.model');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return { tenantId: rootAccountIdFromRequest(req), actorId: req.user?._id, user: req.user, ip: req.ip, requestId: req.requestId };
}

function fail(res, req, err) {
  if (err.status) return res.status(err.status).json({ success: false, message: err.message, code: err.code });
  if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ success: false, message: plainValidationMessage(err) });
  if (err.code === 11000) return res.status(409).json({ success: false, message: 'That already exists' });
  console.error('Fees request failed:', req.originalUrl, err.message);
  return res.status(500).json({ success: false, message: 'Something went wrong' });
}

function handle(fn, { created = false } = {}) {
  return async (req, res) => {
    try {
      const result = await fn(req, ctxFrom(req));
      res.status(created ? 201 : 200).json({ success: true, data: result });
    } catch (err) {
      fail(res, req, err);
    }
  };
}

exports.settings = handle((req, ctx) => fees.getSettings(ctx));
exports.saveSettings = handle((req, ctx) => fees.saveSettings(ctx, req.body));
exports.heads = handle((req, ctx) => fees.listHeads(ctx));
exports.createHead = handle((req, ctx) => fees.saveHead(ctx, null, req.body), { created: true });
exports.updateHead = handle((req, ctx) => fees.saveHead(ctx, req.params.id, req.body));
exports.structures = handle((req, ctx) => fees.listStructures(ctx, req.query));
exports.createStructure = handle((req, ctx) => fees.saveStructure(ctx, null, req.body), { created: true });
exports.updateStructure = handle((req, ctx) => fees.saveStructure(ctx, req.params.id, req.body));
exports.applyStructure = handle((req, ctx) => fees.applyStructure(ctx, req.params.id));
exports.concessions = handle((req, ctx) => fees.listConcessions(ctx, req.query));
exports.addConcession = handle((req, ctx) => fees.addConcession(ctx, req.body), { created: true });
exports.endConcession = handle((req, ctx) => fees.endConcession(ctx, req.params.id));
exports.siblings = handle((req, ctx) => fees.siblingGroups(ctx));
exports.applySiblings = handle((req, ctx) => fees.applySiblingDiscount(ctx, req.body));
exports.addCharge = handle((req, ctx) => fees.addCharge(ctx, req.body), { created: true });
exports.cancelDemand = handle((req, ctx) => fees.cancelDemand(ctx, req.params.id, req.body));
exports.waive = handle((req, ctx) => fees.waive(ctx, req.params.id, req.body));
exports.collect = handle((req, ctx) => fees.collect(ctx, req.body), { created: true });
exports.voidPayment = handle((req, ctx) => fees.voidPayment(ctx, req.params.id, req.body));
exports.receipt = handle((req, ctx) => fees.receipt(ctx, req.params.id));
exports.payments = handle((req, ctx) => fees.listPayments(ctx, req.query));
exports.dues = handle((req, ctx) => fees.dues(ctx, req.query));
exports.ledger = handle((req, ctx) => fees.ledger(ctx, req.params.studentId));
exports.setHold = handle((req, ctx) => fees.setHold(ctx, req.params.studentId, req.body));
exports.remind = handle((req, ctx) => fees.sendReminders(ctx, req.body));
exports.summary = handle((req, ctx) => fees.summary(ctx, req.query));
exports.gatewayStatus = handle(() => ({ online: gateway.enabled() }));
exports.onlineToCheck = handle((req, ctx) => gateway.needsOffice(ctx));
exports.onlineRetry = handle((req, ctx) => gateway.retryNeedsOffice(ctx, req.params.id));
exports.onlineRefunded = handle((req, ctx) => gateway.markRefunded(ctx, req.params.id, req.body));

exports.tally = async (req, res) => {
  try {
    const out = await fees.tallyExport(ctxFrom(req), req.query);
    res.setHeader('Content-Type', `${out.contentType}; charset=utf-8`);
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // A file download (XML or CSV attachment, never rendered as HTML); values are escaped by the exporter.
    // nosemgrep: javascript.express.security.audit.xss.direct-response-write.direct-response-write
    res.send(Buffer.from(out.body, 'utf8'));
  } catch (err) {
    fail(res, req, err);
  }
};

/** Student search and class list for the fees desk (accountants cannot use the records API). */
exports.students = handle(async (req, ctx) => {
  const filter = { rootAccountId: ctx.tenantId };
  const q = String(req.query.search || '').trim().slice(0, 80);
  if (q) {
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { firstName: new RegExp(safe, 'i') },
      { middleName: new RegExp(safe, 'i') },
      { lastName: new RegExp(safe, 'i') },
      { admissionNumber: new RegExp(`^${safe}`, 'i') },
    ];
    const classMatch = q.match(/^([A-Za-z0-9]+)\s*[-/]\s*([A-Za-z0-9]+)$/);
    if (classMatch) {
      const level = classMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const section = classMatch[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or.push({ classLevel: new RegExp(`^${level}$`, 'i'), section: new RegExp(`^${section}$`, 'i') });
    }
  }
  if (req.query.classLevel) filter.classLevel = String(req.query.classLevel);
  if (req.query.section) filter.section = String(req.query.section);
  return StudentRecord.find(filter).select('firstName middleName lastName admissionNumber classLevel section rollNumber status').sort({ firstName: 1 }).limit(Math.min(200, Number(req.query.limit) || 20)).lean();
});
exports.classes = handle(async (req, ctx) => {
  const rows = await ClassGroup.find({ rootAccountId: ctx.tenantId, active: true }).select('classLevel section academicYear').lean();
  return rows;
});

// Parent side
exports.parentFees = handle(async (req, ctx) => {
  const { student } = await parent.myChild(ctx, req.params.studentId);
  return { ...(await fees.ledger(ctx, student._id, { forParent: true })), online: gateway.enabled() };
});
exports.parentReceipt = handle(async (req, ctx) => {
  const { student } = await parent.myChild(ctx, req.params.studentId);
  return fees.receipt(ctx, req.params.receiptId, { forStudentIds: [student._id] });
});
exports.parentStartOrder = handle(async (req, ctx) => {
  const { student } = await parent.myChild(ctx, req.params.studentId);
  return gateway.startOrder(ctx, student._id, req.body);
}, { created: true });
exports.parentVerify = handle((req, ctx) => gateway.verifyCheckout(ctx, req.body));

exports.webhook = async (req, res) => {
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    const out = await gateway.webhook(raw, req.get('x-razorpay-signature'));
    res.json({ success: true, data: out });
  } catch (err) {
    fail(res, req, err);
  }
};

exports.importOpeningDues = handle((req, ctx) => openingDues.importOpeningDues(ctx, { csvText: req.body?.csvText, dryRun: req.body?.dryRun !== false }));
exports.openingDuesTemplate = (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="opening-dues-template.csv"');
  res.send(openingDues.templateCsv());
};
