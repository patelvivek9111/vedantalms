/**
 * Automatic postings to the books from fees, payroll and bills. Each posting carries its
 * source, so running it twice never double-counts. Callers never fail because of the
 * books: every function here catches its own errors and logs them, and the accountant can
 * re-run "post anything missing" later.
 */
const books = require('./books.service');
const JournalEntry = require('../../models/accounts/journalEntry.model');

async function enabled(tenantId, date) {
  const s = await books.settingsOf(tenantId);
  if (!s.autoPost) return false;
  if (s.booksFrom && date && new Date(date) < s.booksFrom) return false;
  return true;
}
const accounts = async (tenantId, keys) => {
  const out = {};
  for (const k of keys) out[k] = (await books.accountByKey(tenantId, k))._id;
  return out;
};
const PAYMENT_ACCOUNT = { cash: 'cash' };
const moneyAccount = (mode) => PAYMENT_ACCOUNT[mode] || 'bank';

/** Fee receipt: cash or bank up; fee income, late fee and GST payable credited. */
async function postFeeReceipt(tenantId, payment) {
  if (!(await enabled(tenantId, payment.paidOn))) return null;
  const a = await accounts(tenantId, [moneyAccount(payment.mode), 'fee_income', 'late_fee_income', 'gst_output']);
  let late = 0;
  let gst = 0;
  for (const al of payment.allocations || []) {
    late += al.lateFee || 0;
    for (const h of al.heads || []) gst += h.gst || 0;
  }
  const fee = payment.amount - late - gst;
  return books.post(tenantId, {
    date: payment.paidOn,
    kind: 'receipt',
    narration: `Fee receipt ${payment.receiptNumber}${payment.payerName ? ` from ${payment.payerName}` : ''}`,
    lines: [
      { accountId: a[moneyAccount(payment.mode)], debit: payment.amount, note: [payment.mode, payment.reference].filter(Boolean).join(' ') },
      { accountId: a.fee_income, credit: fee },
      { accountId: a.late_fee_income, credit: late },
      { accountId: a.gst_output, credit: gst },
    ],
    source: { type: 'fee_receipt', id: String(payment._id) },
    moveIntoOpenPeriod: true,
  });
}

/** A cancelled receipt or a bounced cheque: reverse the receipt's voucher on the day it happened. */
async function reverseFeeReceipt(tenantId, payment) {
  const entry = await JournalEntry.findOne({ rootAccountId: tenantId, 'source.type': 'fee_receipt', 'source.id': String(payment._id) }).lean();
  if (!entry) return null;
  return books.reverse(tenantId, entry, { date: payment.statusChangedAt || new Date(), narration: `Receipt ${payment.receiptNumber} ${payment.status === 'bounced' ? 'cheque bounced' : 'cancelled'}`, source: { type: 'fee_receipt_void', id: String(payment._id) } });
}

/** Locked payroll: salary and employer contributions as expenses; net pay and every deduction as dues. */
async function postPayroll(tenantId, run) {
  const end = new Date(Date.UTC(Number(run.month.slice(0, 4)), Number(run.month.slice(5, 7)), 0));
  if (!(await enabled(tenantId, end))) return null;
  const Payslip = require('../../models/payroll/payslip.model');
  const slips = await Payslip.find({ rootAccountId: tenantId, runId: run._id }).lean();
  if (!slips.length) return null;
  const sum = (f) => slips.reduce((s, p) => s + (f(p) || 0), 0);
  const gross = sum((p) => p.gross);
  const net = sum((p) => p.net);
  const pfEmp = sum((p) => p.statutory?.pfEmployee);
  const pfEr = sum((p) => (p.statutory?.pfEmployer || 0) + (p.statutory?.epsEmployer || 0) + (p.statutory?.edli || 0) + (p.statutory?.pfAdmin || 0));
  const esiEmp = sum((p) => p.statutory?.esiEmployee);
  const esiEr = sum((p) => p.statutory?.esiEmployer);
  const pt = sum((p) => p.statutory?.pt);
  const tds = sum((p) => p.statutory?.tds);
  const other = sum((p) => p.totalDeductions) - pfEmp - esiEmp - pt - tds;
  const a = await accounts(tenantId, ['salary_expense', 'pf_expense', 'esi_expense', 'salary_payable', 'pf_payable', 'esi_payable', 'pt_payable', 'tds_payable', 'other_deductions']);
  return books.post(tenantId, {
    date: end,
    kind: 'journal',
    narration: `Salaries for ${run.month} (${slips.length} staff)`,
    lines: [
      { accountId: a.salary_expense, debit: gross },
      { accountId: a.pf_expense, debit: pfEr },
      { accountId: a.esi_expense, debit: esiEr },
      { accountId: a.salary_payable, credit: net },
      { accountId: a.pf_payable, credit: pfEmp + pfEr },
      { accountId: a.esi_payable, credit: esiEmp + esiEr },
      { accountId: a.pt_payable, credit: pt },
      { accountId: a.tds_payable, credit: tds },
      { accountId: a.other_deductions, credit: other },
    ],
    source: { type: 'payroll', id: String(run._id) },
    moveIntoOpenPeriod: true,
  });
}

/** Salaries paid from the bank (those on hold stay owed). */
async function postSalaryPayment(tenantId, run) {
  if (!(await enabled(tenantId, run.paidOn))) return null;
  const Payslip = require('../../models/payroll/payslip.model');
  const slips = await Payslip.find({ rootAccountId: tenantId, runId: run._id, onHold: { $ne: true } }).select('net').lean();
  const paid = slips.reduce((s, p) => s + (p.net > 0 ? p.net : 0), 0);
  if (!paid) return null;
  const a = await accounts(tenantId, ['salary_payable', 'bank']);
  return books.post(tenantId, {
    date: run.paidOn || new Date(),
    kind: 'payment',
    narration: `Salaries for ${run.month} paid${run.paymentRef ? `, ref ${run.paymentRef}` : ''}`,
    lines: [
      { accountId: a.salary_payable, debit: paid },
      { accountId: a.bank, credit: paid, note: run.paymentRef || '' },
    ],
    source: { type: 'salary_payment', id: String(run._id) },
    moveIntoOpenPeriod: true,
  });
}

/** A bill: the expense (with GST added in, unless it can be claimed back), paid from cash or bank, less any TDS kept back. */
async function postExpense(tenantId, expense) {
  const a = await accounts(tenantId, ['gst_input', 'tds_payable']);
  const total = expense.amount + expense.gst;
  return books.post(tenantId, {
    date: expense.date,
    kind: 'payment',
    narration: `${expense.number}: ${expense.vendor}${expense.billNumber ? `, bill ${expense.billNumber}` : ''}${expense.note ? ` (${expense.note})` : ''}`,
    lines: [
      { accountId: expense.accountId, debit: expense.claimGst ? expense.amount : total },
      { accountId: a.gst_input, debit: expense.claimGst ? expense.gst : 0 },
      { accountId: expense.paidFrom, credit: total - (expense.tdsDeducted || 0), note: [expense.mode, expense.reference].filter(Boolean).join(' ') },
      { accountId: a.tds_payable, credit: expense.tdsDeducted || 0 },
    ],
    source: { type: 'expense', id: String(expense._id) },
    createdBy: expense.createdBy,
  });
}

/** Wraps a posting so the caller never fails because of the books. */
function safely(label, fn) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      console.error(`Books: ${label} posting failed:`, err.message);
      return null;
    }
  };
}

/** Post any fee receipts and locked payrolls that are not in the books yet (since the books start). */
async function postMissing(tenantId) {
  const s = await books.settingsOf(tenantId);
  const FeePayment = require('../../models/sis/feePayment.model');
  const PayrollRun = require('../../models/payroll/payrollRun.model');
  const done = new Set((await JournalEntry.find({ rootAccountId: tenantId, 'source.type': { $in: ['fee_receipt', 'fee_receipt_void', 'payroll', 'salary_payment'] } }).select('source').lean()).map((e) => `${e.source.type}:${e.source.id}`));
  const out = { receipts: 0, cancelled: 0, payroll: 0, salaryPayments: 0 };
  const pf = { rootAccountId: tenantId, ...(s.booksFrom ? { paidOn: { $gte: s.booksFrom } } : {}) };
  for (const p of await FeePayment.find(pf).sort({ paidOn: 1 }).lean()) {
    if (!done.has(`fee_receipt:${p._id}`) && (await postFeeReceipt(tenantId, p))) out.receipts += 1;
    if (p.status !== 'valid' && !done.has(`fee_receipt_void:${p._id}`) && (await reverseFeeReceipt(tenantId, p))) out.cancelled += 1;
  }
  for (const r of await PayrollRun.find({ rootAccountId: tenantId, status: { $ne: 'draft' } }).sort({ month: 1 }).lean()) {
    if (!done.has(`payroll:${r._id}`) && (await postPayroll(tenantId, r))) out.payroll += 1;
    if (r.status === 'paid' && !done.has(`salary_payment:${r._id}`) && (await postSalaryPayment(tenantId, r))) out.salaryPayments += 1;
  }
  return out;
}

module.exports = {
  postFeeReceipt: safely('fee receipt', postFeeReceipt),
  reverseFeeReceipt: safely('fee cancellation', reverseFeeReceipt),
  postPayroll: safely('payroll', postPayroll),
  postSalaryPayment: safely('salary payment', postSalaryPayment),
  postExpense,
  postMissing,
};
