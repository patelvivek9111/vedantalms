/**
 * Bills the school pays, the GST summary for the CA, and bank reconciliation.
 * Accountant and school admin only.
 */
const crypto = require('crypto');
const Expense = require('../../models/accounts/expense.model');
const LedgerAccount = require('../../models/accounts/ledgerAccount.model');
const JournalEntry = require('../../models/accounts/journalEntry.model');
const BankStatementLine = require('../../models/accounts/bankStatementLine.model');
const SisCounter = require('../../models/sis/sisCounter.model');
const books = require('./books.service');
const { postExpense } = require('./posting.service');

const { httpError, oid, day, asBooks, audit } = books;
const MODES = ['cash', 'cheque', 'upi', 'bank_transfer', 'card'];

function paise(v, label, { min = 0 } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min) throw httpError(400, `${label} must be a whole number of paise`);
  return n;
}

// ═════════ Expenses ═════════

async function createExpense(ctx, body = {}) {
  const tenantId = asBooks(ctx);
  await books.ensureChart(tenantId);
  const date = day(body.date || new Date());
  const vendor = String(body.vendor || '').trim();
  if (!vendor) throw httpError(400, 'Who was paid?');
  const amount = paise(body.amount, 'Amount', { min: 1 });
  const gstRate = Number(body.gstRate || 0);
  if (![0, 5, 12, 18, 28].includes(gstRate)) throw httpError(400, 'GST rate is 0, 5, 12, 18 or 28');
  const gst = body.gst !== undefined && body.gst !== '' ? paise(body.gst, 'GST') : Math.round((amount * gstRate) / 100);
  const tdsDeducted = body.tdsDeducted ? paise(body.tdsDeducted, 'TDS') : 0;
  if (tdsDeducted > amount) throw httpError(400, 'TDS cannot be more than the bill');
  const account = await LedgerAccount.findOne({ rootAccountId: tenantId, _id: oid(body.accountId, 'expense head'), active: true }).lean();
  if (!account || !(account.type === 'expense' || (account.type === 'asset' && !account.isBank && !['cash', 'gst_input'].includes(account.key)))) throw httpError(400, 'Choose an expense head (or an asset, for things the school buys to keep)');
  const mode = MODES.includes(body.mode) ? body.mode : 'bank_transfer';
  let paidFrom;
  if (body.paidFrom) {
    paidFrom = await LedgerAccount.findOne({ rootAccountId: tenantId, _id: oid(body.paidFrom, 'paid from'), active: true }).lean();
    if (!paidFrom || !['asset', 'liability'].includes(paidFrom.type)) throw httpError(400, 'Paid from must be cash, a bank or creditors');
  } else paidFrom = await books.accountByKey(tenantId, mode === 'cash' ? 'cash' : 'bank');
  const seq = await SisCounter.next(tenantId, `expense:${books.financialYear(date)}`);
  const doc = await Expense.create({
    rootAccountId: tenantId,
    accountId: tenantId,
    number: `EXP/${books.financialYear(date).slice(2).replace('-', '')}/${String(seq).padStart(5, '0')}`,
    date,
    vendor: vendor.slice(0, 160),
    vendorGstin: String(body.vendorGstin || '').trim().toUpperCase(),
    billNumber: String(body.billNumber || '').trim().slice(0, 40),
    accountId: account._id,
    amount,
    gstRate,
    gst,
    claimGst: Boolean(body.claimGst),
    tdsDeducted,
    paidFrom: paidFrom._id,
    mode,
    reference: String(body.reference || '').slice(0, 80),
    note: String(body.note || '').slice(0, 300),
    purchaseRequestId: body.purchaseRequestId ? oid(body.purchaseRequestId, 'purchase request') : null,
    createdBy: ctx.actorId,
  });
  try {
    const j = await postExpense(tenantId, doc.toObject());
    doc.journalId = j._id;
    await doc.save();
  } catch (err) {
    // A bill that cannot go into the books (a closed period) is not kept either.
    await Expense.deleteOne({ rootAccountId: tenantId, _id: doc._id });
    throw err;
  }
  await audit(ctx, tenantId, 'accounts.expense', doc._id, 'accounts.expense.created', { number: doc.number, vendor: doc.vendor, amount, gst });
  return doc.toObject();
}

async function cancelExpense(ctx, id, { reason } = {}) {
  const tenantId = asBooks(ctx);
  if (!String(reason || '').trim()) throw httpError(400, 'Give a reason');
  const e = await Expense.findOneAndUpdate({ rootAccountId: tenantId, _id: oid(id, 'expense'), status: 'posted' }, { $set: { status: 'cancelled', note: `Cancelled: ${String(reason).slice(0, 200)}` } }, { returnDocument: 'after' }).lean();
  if (!e) throw httpError(404, 'Bill not found or already cancelled');
  const j = e.journalId ? await JournalEntry.findOne({ rootAccountId: tenantId, _id: e.journalId }).lean() : null;
  if (j) await books.reverse(tenantId, j, { date: new Date(), narration: `${e.number} cancelled: ${String(reason).slice(0, 200)}`, createdBy: ctx.actorId });
  await audit(ctx, tenantId, 'accounts.expense', e._id, 'accounts.expense.cancelled', { number: e.number, reason: String(reason).slice(0, 200) }, 'warning');
  return e;
}

async function listExpenses(ctx, { from, to, accountId, q } = {}) {
  const tenantId = asBooks(ctx);
  const filter = { rootAccountId: tenantId };
  if (from || to) filter.date = { ...(from ? { $gte: day(from, 'From') } : {}), ...(to ? { $lte: day(to, 'To') } : {}) };
  if (accountId) filter.accountId = oid(accountId, 'expense head');
  if (q) filter.vendor = { $regex: String(q).slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const rows = await Expense.find(filter).sort({ date: -1, number: -1 }).limit(500).lean();
  return { rows, total: rows.filter((r) => r.status === 'posted').reduce((s, r) => s + r.amount + r.gst, 0) };
}

// ═════════ GST summary ═════════

/** Output GST on fees by rate (from each receipt's per-head split) and input GST on bills, for a period. */
async function gstSummary(ctx, { from, to } = {}) {
  const tenantId = asBooks(ctx);
  const f = day(from, 'From');
  const t = day(to, 'To');
  const FeePayment = require('../../models/sis/feePayment.model');
  const pays = await FeePayment.find({ rootAccountId: tenantId, status: 'valid', paidOn: { $gte: f, $lte: t } }).select('allocations').lean();
  const out = new Map();
  for (const p of pays)
    for (const a of p.allocations || [])
      for (const h of a.heads || []) {
        const rate = h.gstRate || 0;
        const r = out.get(rate) || { rate, taxable: 0, gst: 0 };
        r.taxable += h.taxable || 0;
        r.gst += h.gst || 0;
        out.set(rate, r);
      }
  const bills = await Expense.find({ rootAccountId: tenantId, status: 'posted', date: { $gte: f, $lte: t }, gst: { $gt: 0 } }).lean();
  const input = new Map();
  for (const b of bills) {
    const r = input.get(b.gstRate) || { rate: b.gstRate, taxable: 0, gst: 0, claimable: 0, bills: 0 };
    r.taxable += b.amount;
    r.gst += b.gst;
    if (b.claimGst) r.claimable += b.gst;
    r.bills += 1;
    input.set(b.gstRate, r);
  }
  const output = [...out.values()].sort((a, b) => a.rate - b.rate);
  const inputs = [...input.values()].sort((a, b) => a.rate - b.rate);
  const outGst = output.reduce((s, r) => s + r.gst, 0);
  const claim = inputs.reduce((s, r) => s + r.claimable, 0);
  return { from: f, to: t, output, input: inputs, outputGst: outGst, claimableInput: claim, payable: Math.max(0, outGst - claim), note: 'Check rates and claims with your CA before filing.' };
}

// ═════════ Bank reconciliation ═════════

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** Indian bank statements: DD/MM/YYYY, DD-MM-YY, DD-Mon-YYYY or YYYY-MM-DD. */
function statementDate(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = /^(\d{1,2})[/\-. ](\d{1,2}|[A-Za-z]{3})[/\-. ](\d{2,4})$/.exec(s);
  if (!m) return null;
  const mon = /^\d+$/.test(m[2]) ? Number(m[2]) : MONTHS[m[2].toLowerCase()];
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  const d = new Date(Date.UTC(y, mon - 1, Number(m[1])));
  return mon && d.getUTCDate() === Number(m[1]) ? d : null;
}
const amountOf = (v) => {
  const s = String(v || '').replace(/[,₹\s]/g, '').replace(/(Cr|Dr)$/i, '');
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

/**
 * Upload a statement (CSV). Columns are found by name: date, narration/description,
 * reference/cheque, withdrawal/debit, deposit/credit (or one amount column), balance.
 * Lines already uploaded are skipped. Then lines are matched to the books.
 */
async function importStatement(ctx, { bankAccountId, csv } = {}) {
  const tenantId = asBooks(ctx);
  const bank = await LedgerAccount.findOne({ rootAccountId: tenantId, _id: oid(bankAccountId, 'bank account'), isBank: true }).lean();
  if (!bank) throw httpError(400, 'Choose a bank account');
  if (String(csv || '').length > 5 * 1024 * 1024) throw httpError(413, 'Statement is too large (5 MB at most)');
  const rows = parseCsv(csv);
  const hi = rows.findIndex((r) => r.some((c) => /date/i.test(c)) && r.some((c) => /(withdraw|debit|deposit|credit|amount)/i.test(c)));
  if (hi < 0) throw httpError(400, 'Could not find the header row (it needs a date column and withdrawal / deposit or amount columns)');
  const h = rows[hi].map((c) => c.trim().toLowerCase());
  const col = (re, not) => h.findIndex((c) => re.test(c) && !(not && not.test(c)));
  const ci = {
    date: col(/^(txn |transaction |tran |value )?date/, /value/) >= 0 ? col(/^(txn |transaction |tran |value )?date/, /value/) : col(/date/),
    desc: col(/(narration|description|particulars|remarks|details)/),
    ref: col(/(ref|cheque|chq|utr)/),
    out: col(/(withdraw|debit|dr\b)/),
    in: col(/(deposit|credit|cr\b)/),
    amount: col(/^amount/),
    balance: col(/balance/),
  };
  let added = 0;
  let skipped = 0;
  const problems = [];
  for (let i = hi + 1; i < rows.length; i += 1) {
    const r = rows[i];
    const date = statementDate(r[ci.date]);
    if (!date) {
      if (r.join('').trim()) skipped += 1;
      continue;
    }
    let amount;
    if (ci.out >= 0 || ci.in >= 0) amount = (ci.in >= 0 ? amountOf(r[ci.in]) : 0) - (ci.out >= 0 ? amountOf(r[ci.out]) : 0);
    else amount = amountOf(r[ci.amount]);
    if (!Number.isFinite(amount) || !amount) {
      problems.push(`Line ${i + 1}: no amount`);
      continue;
    }
    const description = ci.desc >= 0 ? String(r[ci.desc] || '').trim().slice(0, 300) : '';
    const reference = ci.ref >= 0 ? String(r[ci.ref] || '').trim().slice(0, 80) : '';
    const balance = ci.balance >= 0 && String(r[ci.balance] || '').trim() ? amountOf(r[ci.balance]) : null;
    const fingerprint = crypto.createHash('sha1').update([date.toISOString().slice(0, 10), amount, reference, description, balance].join('|')).digest('hex');
    try {
      await BankStatementLine.create({ rootAccountId: tenantId, accountId: tenantId, bankAccountId: bank._id, date, description, reference, amount, balance: Number.isFinite(balance) ? balance : null, fingerprint, importedBy: ctx.actorId });
      added += 1;
    } catch (err) {
      if (err.code !== 11000) throw err;
      skipped += 1;
    }
  }
  const matched = await autoMatch(tenantId, bank._id);
  await audit(ctx, tenantId, 'accounts.bank', bank._id, 'accounts.statement.imported', { added, skipped, matched });
  return { added, skipped, matched, problems: problems.slice(0, 20) };
}

/** Book lines on the bank account not yet tied to a statement line. */
async function openBookLines(tenantId, bankId, { from, to } = {}) {
  const used = new Set((await BankStatementLine.find({ rootAccountId: tenantId, bankAccountId: bankId, 'matched.lineId': { $ne: null } }).select('matched.lineId').lean()).map((l) => String(l.matched.lineId)));
  const filter = { rootAccountId: tenantId, 'lines.accountId': bankId };
  if (from || to) filter.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  const entries = await JournalEntry.find(filter).sort({ date: 1 }).limit(20000).lean();
  const out = [];
  for (const e of entries)
    for (const l of e.lines)
      if (String(l.accountId) === String(bankId) && !used.has(String(l._id))) out.push({ journalId: e._id, lineId: l._id, date: e.date, number: e.number, narration: e.narration, note: l.note, amount: l.debit - l.credit });
  return out;
}

/** Same amount, within 4 days; a matching reference wins, then the nearest date. */
async function autoMatch(tenantId, bankId) {
  const lines = await BankStatementLine.find({ rootAccountId: tenantId, bankAccountId: bankId, 'matched.lineId': null }).sort({ date: 1 }).lean();
  if (!lines.length) return 0;
  const minD = new Date(lines[0].date.getTime() - 4 * 86400000);
  const maxD = new Date(lines[lines.length - 1].date.getTime() + 4 * 86400000);
  const book = await openBookLines(tenantId, bankId, { from: minD, to: maxD });
  const taken = new Set();
  let n = 0;
  for (const s of lines) {
    const cands = book.filter((b) => !taken.has(String(b.lineId)) && b.amount === s.amount && Math.abs(b.date - s.date) <= 4 * 86400000);
    if (!cands.length) continue;
    const ref = s.reference && s.reference.length >= 4 ? s.reference.toLowerCase() : '';
    cands.sort((a, b) => {
      const ra = ref && `${a.note} ${a.narration}`.toLowerCase().includes(ref) ? 0 : 1;
      const rb = ref && `${b.note} ${b.narration}`.toLowerCase().includes(ref) ? 0 : 1;
      return ra - rb || Math.abs(a.date - s.date) - Math.abs(b.date - s.date);
    });
    const pick = cands[0];
    taken.add(String(pick.lineId));
    const res = await BankStatementLine.updateOne({ rootAccountId: tenantId, _id: s._id, 'matched.lineId': null }, { $set: { matched: { journalId: pick.journalId, lineId: pick.lineId, by: 'auto', at: new Date() } } });
    n += res.modifiedCount;
  }
  return n;
}

async function reconciliation(ctx, { bankAccountId, to } = {}) {
  const tenantId = asBooks(ctx);
  await books.ensureChart(tenantId);
  const banks = await LedgerAccount.find({ rootAccountId: tenantId, isBank: true }).sort({ code: 1 }).lean();
  const bank = bankAccountId ? banks.find((b) => String(b._id) === String(bankAccountId)) : banks[0];
  if (!bank) throw httpError(404, 'No bank account in the chart');
  const t = to ? day(to, 'As on') : new Date();
  const bal = (await books.balances(tenantId, { to: t })).get(String(bank._id));
  const bookBalance = (bank.openingBalance || 0) + (bal?.net || 0);
  const unmatchedStatement = await BankStatementLine.find({ rootAccountId: tenantId, bankAccountId: bank._id, 'matched.lineId': null, date: { $lte: t } }).sort({ date: 1 }).limit(1000).lean();
  const unmatchedBook = await openBookLines(tenantId, bank._id, { to: t });
  const last = await BankStatementLine.findOne({ rootAccountId: tenantId, bankAccountId: bank._id, date: { $lte: t }, balance: { $ne: null } }).sort({ date: -1, _id: -1 }).lean();
  const matchedCount = await BankStatementLine.countDocuments({ rootAccountId: tenantId, bankAccountId: bank._id, 'matched.lineId': { $ne: null } });
  return { banks: banks.map((b) => ({ _id: b._id, code: b.code, name: b.name })), bank: { _id: bank._id, code: bank.code, name: bank.name }, asOn: t, bookBalance, statementBalance: last ? last.balance : null, statementDate: last ? last.date : null, matchedCount, unmatchedStatement, unmatchedBook: unmatchedBook.slice(0, 1000) };
}

async function matchLine(ctx, id, { lineId, unmatch } = {}) {
  const tenantId = asBooks(ctx);
  const s = await BankStatementLine.findOne({ rootAccountId: tenantId, _id: oid(id, 'statement line') }).lean();
  if (!s) throw httpError(404, 'Statement line not found');
  if (unmatch) {
    await BankStatementLine.updateOne({ rootAccountId: tenantId, _id: s._id }, { $set: { matched: { journalId: null, lineId: null, by: '', at: null } } });
    return { ok: true };
  }
  const l = oid(lineId, 'book line');
  const e = await JournalEntry.findOne({ rootAccountId: tenantId, 'lines._id': l }).lean();
  const line = e?.lines.find((x) => String(x._id) === String(l));
  if (!line || String(line.accountId) !== String(s.bankAccountId)) throw httpError(400, 'That line is not on this bank account');
  if (await BankStatementLine.exists({ rootAccountId: tenantId, 'matched.lineId': l })) throw httpError(409, 'That book line is already matched');
  if (line.debit - line.credit !== s.amount) throw httpError(400, 'The amounts are different. Post the difference (like bank charges) first.');
  await BankStatementLine.updateOne({ rootAccountId: tenantId, _id: s._id }, { $set: { matched: { journalId: e._id, lineId: l, by: 'manual', at: new Date() } } });
  await audit(ctx, tenantId, 'accounts.bank', s.bankAccountId, 'accounts.statement.matched', { statementLine: String(s._id), voucher: e.number });
  return { ok: true };
}

/**
 * For a statement line the books do not have yet (bank charges, interest, a direct deposit):
 * post it against the account chosen, and match it.
 */
async function postFromStatement(ctx, id, { accountId, narration } = {}) {
  const tenantId = asBooks(ctx);
  const s = await BankStatementLine.findOne({ rootAccountId: tenantId, _id: oid(id, 'statement line'), 'matched.lineId': null }).lean();
  if (!s) throw httpError(404, 'Statement line not found or already matched');
  const amt = Math.abs(s.amount);
  const j = await books.post(tenantId, {
    date: s.date,
    kind: s.amount > 0 ? 'receipt' : 'payment',
    narration: String(narration || s.description || 'From bank statement').slice(0, 400),
    lines: s.amount > 0 ? [{ accountId: s.bankAccountId, debit: amt, note: s.reference }, { accountId: oid(accountId, 'account'), credit: amt }] : [{ accountId: oid(accountId, 'account'), debit: amt }, { accountId: s.bankAccountId, credit: amt, note: s.reference }],
    source: { type: 'bank_statement', id: String(s._id) },
    createdBy: ctx.actorId,
  });
  const line = j.lines.find((l) => String(l.accountId) === String(s.bankAccountId));
  await BankStatementLine.updateOne({ rootAccountId: tenantId, _id: s._id }, { $set: { matched: { journalId: j._id, lineId: line._id, by: 'manual', at: new Date() } } });
  await audit(ctx, tenantId, 'accounts.bank', s.bankAccountId, 'accounts.statement.posted', { statementLine: String(s._id), voucher: j.number });
  return j;
}

module.exports = { createExpense, cancelExpense, listExpenses, gstSummary, importStatement, reconciliation, matchLine, postFromStatement, statementDate, parseCsv };

// ═════════ Audit checks ═════════

/**
 * What an auditor asks first: do the fee receipts and payroll agree with the books, do the
 * books balance, and who made manual vouchers.
 */
async function auditChecks(ctx, { from, to } = {}) {
  const tenantId = asBooks(ctx);
  const f = day(from, 'From');
  const t = day(to, 'To');
  const FeePayment = require('../../models/sis/feePayment.model');
  const PayrollRun = require('../../models/payroll/payrollRun.model');
  const settings = await books.settingsOf(tenantId);
  const receipts = await FeePayment.find({ rootAccountId: tenantId, paidOn: { $gte: f, $lte: t } }).select('receiptNumber amount status paidOn').lean();
  const posted = await JournalEntry.find({ rootAccountId: tenantId, 'source.type': { $in: ['fee_receipt', 'fee_receipt_void'] }, 'source.id': { $in: receipts.map((r) => String(r._id)) } }).select('source total').lean();
  const has = new Set(posted.map((p) => `${p.source.type}:${p.source.id}`));
  const missingReceipts = receipts.filter((r) => !has.has(`fee_receipt:${r._id}`) && (!settings.booksFrom || r.paidOn >= settings.booksFrom)).map((r) => r.receiptNumber);
  const voidNotReversed = receipts.filter((r) => r.status !== 'valid' && has.has(`fee_receipt:${r._id}`) && !has.has(`fee_receipt_void:${r._id}`)).map((r) => r.receiptNumber);
  const runs = await PayrollRun.find({ rootAccountId: tenantId, status: { $ne: 'draft' } }).select('month status').lean();
  const payPosted = new Set((await JournalEntry.find({ rootAccountId: tenantId, 'source.type': 'payroll' }).select('source').lean()).map((e) => e.source.id));
  const fm = f.toISOString().slice(0, 7);
  const tm = t.toISOString().slice(0, 7);
  const missingPayroll = runs.filter((r) => r.month >= fm && r.month <= tm && !payPosted.has(String(r._id))).map((r) => r.month);
  const tb = await books.trialBalance(ctx, { to: t.toISOString().slice(0, 10) });
  const manual = await JournalEntry.aggregate([{ $match: { rootAccountId: tenantId, date: { $gte: f, $lte: t }, 'source.type': 'manual' } }, { $group: { _id: '$createdBy', count: { $sum: 1 }, total: { $sum: '$total' } } }]);
  const User = require('../../models/user.model');
  const names = new Map((await User.find({ _id: { $in: manual.map((m) => m._id).filter(Boolean) } }).select('firstName lastName').lean()).map((u) => [String(u._id), `${u.firstName || ''} ${u.lastName || ''}`.trim()]));
  const reversals = await JournalEntry.countDocuments({ rootAccountId: tenantId, date: { $gte: f, $lte: t }, reversalOf: { $ne: null } });
  const collected = receipts.filter((r) => r.status === 'valid').reduce((s, r) => s + r.amount, 0);
  return {
    from: f,
    to: t,
    fees: { receipts: receipts.length, collected, missingReceipts: missingReceipts.slice(0, 200), missingCount: missingReceipts.length, voidNotReversed },
    payroll: { lockedMonths: runs.filter((r) => r.month >= fm && r.month <= tm).length, missingPayroll },
    trialBalance: { debit: tb.debit, credit: tb.credit, balanced: tb.balanced },
    manualVouchers: manual.map((m) => ({ by: names.get(String(m._id)) || 'Unknown', count: m.count, total: m.total })),
    reversals,
    closedUpTo: settings.closedUpTo,
    allClear: !missingReceipts.length && !voidNotReversed.length && !missingPayroll.length && tb.balanced,
  };
}

module.exports.auditChecks = auditChecks;
