const books = require('../services/accounts/books.service');
const { plainValidationMessage } = require('../utils/fieldChecks');
const ex = require('../services/accounts/expenses.service');
const posting = require('../services/accounts/posting.service');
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
      console.error('Accounts request failed:', req.originalUrl, err.message);
      return res.status(500).json({ success: false, message: 'Something went wrong' });
    }
  };
}

exports.settings = handle((req, ctx) => books.getSettings(ctx));
exports.saveSettings = handle((req, ctx) => books.saveSettings(ctx, req.body));
exports.accounts = handle((req, ctx) => books.listAccounts(ctx, { withBalances: req.query.balances === '1' }));
exports.saveAccount = handle((req, ctx) => books.saveAccount(ctx, { ...req.body, ...(req.params.id ? { _id: req.params.id } : {}) }), { created: true });
exports.vouchers = handle((req, ctx) => books.listVouchers(ctx, req.query));
exports.createVoucher = handle((req, ctx) => books.createVoucher(ctx, req.body), { created: true });
exports.reverseVoucher = handle((req, ctx) => books.reverseVoucher(ctx, req.params.id, req.body));
exports.ledger = handle((req, ctx) => books.ledger(ctx, req.params.id, req.query));
exports.trialBalance = handle((req, ctx) => books.trialBalance(ctx, req.query));
exports.incomeExpenditure = handle((req, ctx) => books.incomeAndExpenditure(ctx, req.query));
exports.balanceSheet = handle((req, ctx) => books.balanceSheet(ctx, req.query));
exports.dayBook = handle((req, ctx) => books.dayBook(ctx, req.query));
exports.budgets = handle((req, ctx) => books.getBudgets(ctx, req.query));
exports.saveBudgets = handle((req, ctx) => books.saveBudgets(ctx, req.body));
exports.reportCsv = async (req, res) => {
  try {
    const out = await books.reportCsv(ctxFrom(req), req.params.report, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.text);
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Something went wrong' });
  }
};
exports.expenses = handle((req, ctx) => ex.listExpenses(ctx, req.query));
exports.createExpense = handle((req, ctx) => ex.createExpense(ctx, req.body), { created: true });
exports.cancelExpense = handle((req, ctx) => ex.cancelExpense(ctx, req.params.id, req.body));
exports.gst = handle((req, ctx) => ex.gstSummary(ctx, req.query));
exports.reconciliation = handle((req, ctx) => ex.reconciliation(ctx, req.query));
exports.importStatement = handle((req, ctx) => ex.importStatement(ctx, req.body));
exports.matchLine = handle((req, ctx) => ex.matchLine(ctx, req.params.id, req.body));
exports.postFromStatement = handle((req, ctx) => ex.postFromStatement(ctx, req.params.id, req.body), { created: true });
exports.auditChecks = handle((req, ctx) => ex.auditChecks(ctx, req.query));
exports.postMissing = handle(async (req, ctx) => {
  const tenantId = books.asBooks(ctx);
  if (!books.isAdmin(ctx)) throw books.httpError(403, 'Only the school admin can post old records into the books');
  const out = await posting.postMissing(tenantId);
  await books.audit(ctx, tenantId, 'accounts.books', tenantId, 'accounts.backfill', out, 'warning');
  return out;
});
