const people = require('../services/sis/people.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const peopleImport = require('../services/sis/peopleImport.service');
const signInAccounts = require('../services/sis/signInAccounts.service');
const { rootAccountIdFromRequest } = require('../utils/tenantContext');

function ctxFrom(req) {
  return {
    tenantId: rootAccountIdFromRequest(req),
    actorId: req.user._id,
    ip: req.ip,
    requestId: req.requestId,
  };
}

function handle(fn, { created = true } = {}) {
  return async (req, res) => {
    try {
      const result = await fn(req, ctxFrom(req));
      res.status(created && req.method === 'POST' ? 201 : 200).json({ success: true, data: result });
    } catch (err) {
      if (err.status) {
        return res.status(err.status).json({ success: false, message: err.message, code: err.code });
      }
      if (err.name === 'ValidationError' || err.name === 'CastError') {
        return res.status(400).json({ success: false, message: plainValidationMessage(err) });
      }
      console.error('SIS people request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

/** A page of rows, with its page count beside it. */
function handleList(fn) {
  return async (req, res) => {
    try {
      const result = await fn(ctxFrom(req), req.query);
      res.json({ success: true, ...result });
    } catch (err) {
      if (!err.status) console.error('SIS people request failed:', req.originalUrl, err.message);
      res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Something went wrong' });
    }
  };
}

exports.listStudents = handleList(people.listStudents);
exports.listWithoutRecord = handleList(signInAccounts.list);
exports.createFromLogins = handle((req, ctx) => signInAccounts.createRecords(ctx, req.body));
exports.endLeftAccess = handle((req, ctx) => people.endLeftAccess(ctx, req.body), { created: false });
exports.createStudent = handle((req, ctx) => people.createStudent(ctx, req.body));
exports.getStudent = handle((req, ctx) => people.getStudent(ctx, req.params.id, { includeMedical: true }));
exports.updateStudent = handle((req, ctx) => people.updateStudent(ctx, req.params.id, req.body));
exports.grantStudentLogin = handle((req, ctx) => people.grantStudentLogin(ctx, req.params.id, req.body));
exports.resendStudentPasswordLink = handle((req, ctx) => people.resendStudentPasswordLink(ctx, req.params.id, req.body));
exports.addGuardian = handle((req, ctx) => people.addGuardian(ctx, req.params.id, req.body));
exports.updateGuardian = handle((req, ctx) => people.updateGuardian(ctx, req.params.id, req.body));
exports.updateGuardianLink = handle((req, ctx) => people.updateGuardianLink(ctx, req.params.linkId, req.body));
exports.removeGuardianLink = handle((req, ctx) => people.removeGuardianLink(ctx, req.params.linkId));
exports.recordConsent = handle((req, ctx) => people.recordConsent(ctx, req.params.id, req.body));
exports.importStudents = handle((req, ctx) =>
  peopleImport.importStudents(ctx, {
    csvText: req.body?.csvText,
    rows: req.body?.rows,
    dryRun: req.body?.dryRun !== false,
    source: req.body?.source || 'mysl8te',
    mapping: req.body?.mapping,
  }),
  { created: false }
);
exports.importTemplate = (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="student-import-template.csv"');
  res.send(peopleImport.templateCsv());
};
