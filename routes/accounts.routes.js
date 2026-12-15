const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const c = require('../controllers/accounts.controller');

/** The school's books. The service lets in only the accountant and the school admin. */
const router = express.Router();
const money = [protect, authorize('admin', 'accountant')];

router.get('/settings', money, c.settings);
router.put('/settings', money, c.saveSettings);
router.get('/chart', money, c.accounts);
router.post('/chart', money, c.saveAccount);
router.patch('/chart/:id', money, c.saveAccount);
router.get('/chart/:id/ledger', money, c.ledger);
router.get('/vouchers', money, c.vouchers);
router.post('/vouchers', money, c.createVoucher);
router.post('/vouchers/:id/reverse', money, c.reverseVoucher);
router.get('/reports/trial-balance', money, c.trialBalance);
router.get('/reports/income-expenditure', money, c.incomeExpenditure);
router.get('/reports/balance-sheet', money, c.balanceSheet);
router.get('/reports/day-book', money, c.dayBook);
router.get('/reports/gst', money, c.gst);
router.get('/reports/audit', money, c.auditChecks);
router.get('/reports/:report.csv', money, c.reportCsv);
router.get('/budgets', money, c.budgets);
router.put('/budgets', money, c.saveBudgets);
router.get('/expenses', money, c.expenses);
router.post('/expenses', money, c.createExpense);
router.post('/expenses/:id/cancel', money, c.cancelExpense);
router.get('/bank', money, c.reconciliation);
router.post('/bank/statement', money, c.importStatement);
router.post('/bank/lines/:id/match', money, c.matchLine);
router.post('/bank/lines/:id/post', money, c.postFromStatement);
router.post('/post-missing', money, c.postMissing);

module.exports = router;
