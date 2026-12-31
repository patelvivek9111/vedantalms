/**
 * The school's books: chart of accounts, double-entry vouchers, ledgers and the main reports
 * (day book, trial balance, income and expenditure, balance sheet, budget against actual).
 *
 * Who: the accountant and the school admin. Only the admin closes a period or changes the
 * start of the books. Vouchers are never edited or deleted: a mistake is undone by a
 * reversing voucher, so the trail stays whole. Amounts are in paise.
 */
const dayText = require('../../utils/dayText');
const mongoose = require('mongoose');
const LedgerAccount = require('../../models/accounts/ledgerAccount.model');
const JournalEntry = require('../../models/accounts/journalEntry.model');
const Budget = require('../../models/accounts/budget.model');
const AccountsSettings = require('../../models/accounts/accountsSettings.model');
const SisCounter = require('../../models/sis/sisCounter.model');
const { permissionRole } = require('../../utils/roles');
const { recordAuditEvent } = require('../academicAudit.service');
const inWords = require('../../utils/plainWords');

const DAY = 86400000;
const TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];
/** Debit-side accounts grow with debits; the rest with credits. */
const DEBIT_SIDE = new Set(['asset', 'expense']);

/** The starting chart. `key` names the accounts that automatic postings use. */
const DEFAULT_CHART = [
  ['1000', 'Cash in hand', 'asset', 'Cash and bank', 'cash'],
  ['1010', 'Bank account', 'asset', 'Cash and bank', 'bank', true],
  ['1100', 'Advances to staff', 'asset', 'Current assets', 'staff_advances'],
  ['1200', 'GST input credit', 'asset', 'Current assets', 'gst_input'],
  ['1300', 'Furniture and equipment', 'asset', 'Fixed assets', 'fixed_assets'],
  ['1310', 'Vehicles', 'asset', 'Fixed assets', ''],
  ['1320', 'Computers', 'asset', 'Fixed assets', ''],
  ['2000', 'Salaries payable', 'liability', 'Current liabilities', 'salary_payable'],
  ['2010', 'PF payable', 'liability', 'Statutory dues', 'pf_payable'],
  ['2020', 'ESI payable', 'liability', 'Statutory dues', 'esi_payable'],
  ['2030', 'Professional tax payable', 'liability', 'Statutory dues', 'pt_payable'],
  ['2040', 'TDS payable', 'liability', 'Statutory dues', 'tds_payable'],
  ['2050', 'GST payable', 'liability', 'Statutory dues', 'gst_output'],
  ['2060', 'Other salary deductions payable', 'liability', 'Current liabilities', 'other_deductions'],
  ['2070', 'Creditors (bills to pay)', 'liability', 'Current liabilities', 'creditors'],
  ['2080', 'Fees received in advance', 'liability', 'Current liabilities', 'fees_advance'],
  ['3000', 'Capital / corpus fund', 'equity', 'Funds', 'capital'],
  ['3010', 'Opening balance difference', 'equity', 'Funds', 'opening'],
  ['4000', 'Fee income', 'income', 'Fees', 'fee_income'],
  ['4010', 'Late fee income', 'income', 'Fees', 'late_fee_income'],
  ['4100', 'Donations', 'income', 'Other income', ''],
  ['4110', 'Interest received', 'income', 'Other income', ''],
  ['4120', 'Other income', 'income', 'Other income', 'other_income'],
  ['5000', 'Salaries and wages', 'expense', 'Staff costs', 'salary_expense'],
  ['5010', 'Employer PF contribution', 'expense', 'Staff costs', 'pf_expense'],
  ['5020', 'Employer ESI contribution', 'expense', 'Staff costs', 'esi_expense'],
  ['5100', 'Electricity and water', 'expense', 'Running costs', ''],
  ['5110', 'Rent', 'expense', 'Running costs', ''],
  ['5120', 'Repairs and maintenance', 'expense', 'Running costs', ''],
  ['5130', 'Stationery and printing', 'expense', 'Running costs', ''],
  ['5140', 'Transport and fuel', 'expense', 'Running costs', ''],
  ['5150', 'Books and library', 'expense', 'Running costs', ''],
  ['5160', 'Events and functions', 'expense', 'Running costs', ''],
  ['5170', 'Telephone and internet', 'expense', 'Running costs', ''],
  ['5180', 'Bank charges', 'expense', 'Running costs', 'bank_charges'],
  ['5190', 'Miscellaneous expenses', 'expense', 'Running costs', 'misc_expense'],
];

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}
function oid(value, label = 'id') {
  if (!mongoose.Types.ObjectId.isValid(String(value || ''))) throw httpError(400, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(String(value));
}
const role = (ctx) => permissionRole(ctx.user);
function asBooks(ctx) {
  if (!ctx.tenantId) throw httpError(400, 'Institution context required');
  if (!['admin', 'accountant'].includes(role(ctx))) throw httpError(403, 'Only the accountant or the school admin can see the books');
  return oid(ctx.tenantId, 'institution');
}
const isAdmin = (ctx) => role(ctx) === 'admin';
function audit(ctx, tenantId, entityType, entityId, action, after = {}, severity = 'info') {
  return recordAuditEvent({ actorId: ctx.actorId, entityType, entityId, action, after, severity, ip: ctx.ip, requestId: ctx.requestId, rootAccountId: tenantId });
}
function day(v, label = 'date') {
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw httpError(400, `${label} is YYYY-MM-DD`);
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw httpError(400, `${label} is not a real date`);
  return d;
}
function financialYear(d) {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
/** "2026-27" → 1 Apr 2026 to 31 Mar 2027. */
function yearRange(year) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(year || ''));
  if (!m) throw httpError(400, 'Year is like 2026-27');
  const y = Number(m[1]);
  return { from: new Date(Date.UTC(y, 3, 1)), to: new Date(Date.UTC(y + 1, 2, 31)) };
}

// ═════════ Settings and chart ═════════

async function settingsOf(tenantId) {
  let s = await AccountsSettings.findOne({ rootAccountId: tenantId }).lean();
  if (!s) {
    try {
      s = (await AccountsSettings.create({ rootAccountId: tenantId, accountId: tenantId })).toObject();
    } catch (err) {
      if (err.code !== 11000) throw err;
      s = await AccountsSettings.findOne({ rootAccountId: tenantId }).lean();
    }
  }
  return s;
}

/** Adds any missing default accounts. Safe to call many times. */
async function ensureChart(tenantId) {
  const have = await LedgerAccount.find({ rootAccountId: tenantId }).select('code key').lean();
  const codes = new Set(have.map((a) => a.code));
  const keys = new Set(have.map((a) => a.key).filter(Boolean));
  const add = DEFAULT_CHART.filter(([code, , , , key]) => !codes.has(code) && !(key && keys.has(key)));
  if (add.length) {
    try {
      await LedgerAccount.insertMany(
        add.map(([code, nm, type, group, key, isBank]) => ({ rootAccountId: tenantId, accountId: tenantId, code, name: nm, type, group, key: key || '', isBank: Boolean(isBank) })),
        { ordered: false }
      );
    } catch (err) {
      if (err.code !== 11000 && !(err.writeErrors || []).every((e) => e.code === 11000)) throw err;
    }
  }
}

async function accountByKey(tenantId, key) {
  let a = await LedgerAccount.findOne({ rootAccountId: tenantId, key }).lean();
  if (!a) {
    await ensureChart(tenantId);
    a = await LedgerAccount.findOne({ rootAccountId: tenantId, key }).lean();
  }
  if (!a) throw httpError(500, `The books have no ${key} account`);
  return a;
}

async function getSettings(ctx) {
  const tenantId = asBooks(ctx);
  return settingsOf(tenantId);
}

async function saveSettings(ctx, body = {}) {
  const tenantId = asBooks(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin changes how the books are kept');
  const cur = await settingsOf(tenantId);
  const set = {};
  if (body.booksFrom !== undefined) set.booksFrom = body.booksFrom ? day(body.booksFrom, 'Books start') : null;
  if (body.closedUpTo !== undefined) {
    set.closedUpTo = body.closedUpTo ? day(body.closedUpTo, 'Closed up to') : null;
    if (set.closedUpTo && set.closedUpTo.getTime() > Date.now()) throw httpError(400, 'You cannot close a period that has not ended');
  }
  if (body.autoPost !== undefined) set.autoPost = Boolean(body.autoPost);
  if (body.gstin !== undefined) {
    const g = String(body.gstin || '').trim().toUpperCase();
    if (g && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) throw httpError(400, 'GSTIN is 15 characters');
    set.gstin = g;
  }
  const out = await AccountsSettings.findOneAndUpdate({ rootAccountId: tenantId, _id: cur._id }, { $set: set }, { returnDocument: 'after' }).lean();
  await audit(ctx, tenantId, 'accounts.settings', cur._id, 'accounts.settings.updated', { ...set }, 'warning');
  return out;
}

async function listAccounts(ctx, { withBalances } = {}) {
  const tenantId = asBooks(ctx);
  await ensureChart(tenantId);
  const accounts = await LedgerAccount.find({ rootAccountId: tenantId }).sort({ code: 1 }).lean();
  if (!withBalances) return accounts;
  const bal = await balances(tenantId, { to: new Date() });
  return accounts.map((a) => ({ ...a, balance: normal(a, (a.openingBalance || 0) + (bal.get(String(a._id))?.net || 0)) }));
}

async function saveAccount(ctx, body = {}) {
  const tenantId = asBooks(ctx);
  const code = String(body.code || '').trim();
  const nm = String(body.name || '').trim();
  if (!/^[0-9A-Za-z-]{1,12}$/.test(code)) throw httpError(400, 'Account code is up to 12 letters or digits');
  if (!nm) throw httpError(400, 'Name the account');
  const fields = { code, name: nm.slice(0, 120), group: String(body.group || '').trim().slice(0, 80), isBank: Boolean(body.isBank), active: body.active !== false };
  if (body.openingBalance !== undefined) {
    const n = Number(body.openingBalance);
    if (!Number.isInteger(n)) throw httpError(400, 'Opening balance is a whole number of paise (debit positive)');
    fields.openingBalance = n;
  }
  try {
    if (body._id) {
      const cur = await LedgerAccount.findOne({ rootAccountId: tenantId, _id: oid(body._id, 'account') }).lean();
      if (!cur) throw httpError(404, 'Account not found');
      if (body.type && body.type !== cur.type && (await JournalEntry.exists({ rootAccountId: tenantId, 'lines.accountId': cur._id }))) throw httpError(409, 'This account has entries, so its type cannot change');
      if (body.type && TYPES.includes(body.type)) fields.type = body.type;
      if (cur.key && fields.active === false) throw httpError(409, 'This account is used by automatic postings and must stay open');
      const out = await LedgerAccount.findOneAndUpdate({ rootAccountId: tenantId, _id: cur._id }, { $set: fields }, { returnDocument: 'after' }).lean();
      await audit(ctx, tenantId, 'accounts.account', cur._id, 'accounts.account.updated', fields);
      return out;
    }
    if (!TYPES.includes(body.type)) throw httpError(400, 'Choose asset, liability, equity, income or expense');
    const doc = await LedgerAccount.create({ rootAccountId: tenantId, accountId: tenantId, ...fields, type: body.type });
    await audit(ctx, tenantId, 'accounts.account', doc._id, 'accounts.account.created', fields);
    return doc.toObject();
  } catch (err) {
    if (err.code === 11000) throw httpError(409, `Account code ${code} is already used`);
    throw err;
  }
}

// ═════════ Vouchers ═════════

async function nextNumber(tenantId, date) {
  const fy = financialYear(date);
  const seq = await SisCounter.next(tenantId, `journal:${fy}`);
  return `JV/${fy.slice(2).replace('-', '')}/${String(seq).padStart(5, '0')}`;
}

/** The first day a new voucher may be dated: after the closed period and not before the books start. */
function openFrom(settings) {
  return settings.closedUpTo ? new Date(settings.closedUpTo.getTime() + DAY) : null;
}

/**
 * Write one voucher. Used by manual entry and by automatic postings. `source` makes
 * automatic postings safe to repeat: the same source is posted once.
 */
async function post(tenantId, { date, kind = 'journal', narration = '', lines, source = null, reversalOf = null, createdBy = null, moveIntoOpenPeriod = false }) {
  const settings = await settingsOf(tenantId);
  let d = day(date);
  const open = openFrom(settings);
  if (open && d < open) {
    if (!moveIntoOpenPeriod) throw httpError(409, `The books are closed up to ${dayText(settings.closedUpTo)}`, 'PERIOD_CLOSED');
    narration = `${narration} (dated ${d.toISOString().slice(0, 10)}, posted after the period was closed)`.trim();
    d = open;
  }
  const clean = (lines || [])
    .map((l) => ({ accountId: oid(l.accountId, 'account'), debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, note: String(l.note || '').slice(0, 200) }))
    .filter((l) => l.debit || l.credit);
  for (const l of clean) {
    if (!Number.isInteger(l.debit) || !Number.isInteger(l.credit) || l.debit < 0 || l.credit < 0) throw httpError(400, 'Amounts are whole paise');
    if (l.debit && l.credit) throw httpError(400, 'A line is either a debit or a credit');
  }
  const debit = clean.reduce((s, l) => s + l.debit, 0);
  const credit = clean.reduce((s, l) => s + l.credit, 0);
  if (clean.length < 2) throw httpError(400, 'A voucher needs at least two lines');
  if (debit !== credit) throw httpError(400, `Debits (${debit / 100}) and credits (${credit / 100}) must be equal`, 'UNBALANCED');
  const ids = [...new Set(clean.map((l) => String(l.accountId)))];
  const found = await LedgerAccount.countDocuments({ rootAccountId: tenantId, _id: { $in: ids }, active: true });
  if (found !== ids.length) throw httpError(400, 'One of the accounts is not in your chart or is closed');
  if (source?.id) {
    const dup = await JournalEntry.findOne({ rootAccountId: tenantId, 'source.type': source.type, 'source.id': String(source.id) }).lean();
    if (dup) return dup;
  }
  try {
    const doc = await JournalEntry.create({ rootAccountId: tenantId, accountId: tenantId, number: await nextNumber(tenantId, d), date: d, kind, narration: String(narration).slice(0, 500), lines: clean, total: debit, source: source ? { type: source.type, id: String(source.id || '') } : { type: 'manual', id: '' }, reversalOf, createdBy });
    return doc.toObject();
  } catch (err) {
    if (err.code === 11000 && source?.id) return JournalEntry.findOne({ rootAccountId: tenantId, 'source.type': source.type, 'source.id': String(source.id) }).lean();
    throw err;
  }
}

/** Undo a voucher with an equal and opposite one. */
async function reverse(tenantId, entry, { date = new Date(), narration, createdBy = null, source = null } = {}) {
  if (entry.reversedBy) return JournalEntry.findOne({ rootAccountId: tenantId, _id: entry.reversedBy }).lean();
  if (entry.reversalOf) throw httpError(409, 'This voucher is itself a reversal');
  const rev = await post(tenantId, {
    date,
    kind: entry.kind,
    narration: narration || `Reversal of ${entry.number}`,
    lines: entry.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, note: l.note })),
    source: source || { type: 'reversal', id: String(entry._id) },
    reversalOf: entry._id,
    createdBy,
    moveIntoOpenPeriod: true,
  });
  await JournalEntry.updateOne({ rootAccountId: tenantId, _id: entry._id, reversedBy: null }, { $set: { reversedBy: rev._id } });
  return rev;
}

async function createVoucher(ctx, body = {}) {
  const tenantId = asBooks(ctx);
  const kind = ['receipt', 'payment', 'journal', 'contra'].includes(body.kind) ? body.kind : 'journal';
  if (day(body.date).getTime() > Date.now() + 366 * 86400000) throw httpError(400, 'Check the voucher date: it is more than a year away');
  const doc = await post(tenantId, { date: body.date, kind, narration: body.narration, lines: body.lines, createdBy: ctx.actorId });
  await audit(ctx, tenantId, 'accounts.journal', doc._id, 'accounts.voucher.created', { number: doc.number, total: doc.total });
  return doc;
}

async function reverseVoucher(ctx, id, { reason, date } = {}) {
  const tenantId = asBooks(ctx);
  if (!String(reason || '').trim()) throw httpError(400, 'Give a reason');
  const entry = await JournalEntry.findOne({ rootAccountId: tenantId, _id: oid(id, 'voucher') }).lean();
  if (!entry) throw httpError(404, 'Voucher not found');
  if (entry.reversedBy) throw httpError(409, 'This voucher is already reversed');
  if (entry.source?.type && !['manual', 'opening'].includes(entry.source.type) && !isAdmin(ctx)) throw httpError(403, 'Automatic postings are undone from where they came from (cancel the receipt or the bill). Only the school admin can reverse them here.');
  const rev = await reverse(tenantId, entry, { date: date ? day(date) : new Date(), narration: `Reversal of ${entry.number}: ${String(reason).slice(0, 200)}`, createdBy: ctx.actorId });
  await audit(ctx, tenantId, 'accounts.journal', entry._id, 'accounts.voucher.reversed', { number: entry.number, reversal: rev.number, reason: String(reason).slice(0, 200) }, 'warning');
  return rev;
}

async function listVouchers(ctx, { from, to, accountId, source, q, page = 1 } = {}) {
  const tenantId = asBooks(ctx);
  const filter = { rootAccountId: tenantId };
  if (from || to) filter.date = { ...(from ? { $gte: day(from, 'From') } : {}), ...(to ? { $lte: day(to, 'To') } : {}) };
  if (accountId) filter['lines.accountId'] = oid(accountId, 'account');
  if (source) filter['source.type'] = String(source);
  if (q) filter.$or = [{ number: { $regex: escape(q), $options: 'i' } }, { narration: { $regex: escape(q), $options: 'i' } }];
  const size = 100;
  const p = Math.max(1, Number(page) || 1);
  const [rows, total] = await Promise.all([JournalEntry.find(filter).sort({ date: -1, number: -1 }).skip((p - 1) * size).limit(size).lean(), JournalEntry.countDocuments(filter)]);
  return { rows, total, page: p, pages: Math.ceil(total / size) };
}
const escape = (s) => String(s).slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ═════════ Balances and reports ═════════

/** Per account: debit total, credit total and net (debit − credit) for a date range. */
async function balances(tenantId, { from = null, to = null } = {}) {
  const match = { rootAccountId: tenantId };
  if (from || to) match.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  const rows = await JournalEntry.aggregate([{ $match: match }, { $unwind: '$lines' }, { $group: { _id: '$lines.accountId', debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' } } }]);
  return new Map(rows.map((r) => [String(r._id), { debit: r.debit, credit: r.credit, net: r.debit - r.credit }]));
}
/** A debit-positive amount shown on the account's normal side. */
const normal = (a, net) => (DEBIT_SIDE.has(a.type) ? net : -net);

async function ledger(ctx, accountId, { from, to } = {}) {
  const tenantId = asBooks(ctx);
  const a = await LedgerAccount.findOne({ rootAccountId: tenantId, _id: oid(accountId, 'account') }).lean();
  if (!a) throw httpError(404, 'Account not found');
  const f = from ? day(from, 'From') : null;
  const t = to ? day(to, 'To') : null;
  const before = f ? (await balances(tenantId, { to: new Date(f.getTime() - 1) })).get(String(a._id))?.net || 0 : 0;
  const opening = (a.openingBalance || 0) + before;
  const filter = { rootAccountId: tenantId, 'lines.accountId': a._id };
  if (f || t) filter.date = { ...(f ? { $gte: f } : {}), ...(t ? { $lte: t } : {}) };
  const entries = await JournalEntry.find(filter).sort({ date: 1, number: 1 }).limit(5000).lean();
  let run = opening;
  const rows = [];
  for (const e of entries) {
    for (const l of e.lines) {
      if (String(l.accountId) !== String(a._id)) continue;
      run += l.debit - l.credit;
      const other = e.lines.filter((x) => String(x.accountId) !== String(a._id)).map((x) => String(x.accountId));
      rows.push({ journalId: e._id, lineId: l._id, date: e.date, number: e.number, narration: e.narration, note: l.note, debit: l.debit, credit: l.credit, balance: normal(a, run), against: other, source: e.source, reversed: Boolean(e.reversedBy || e.reversalOf) });
    }
  }
  const names = new Map((await LedgerAccount.find({ rootAccountId: tenantId, _id: { $in: [...new Set(rows.flatMap((r) => r.against))] } }).select('name').lean()).map((x) => [String(x._id), x.name]));
  for (const r of rows) r.against = r.against.map((x) => names.get(x) || '').filter(Boolean).join(', ');
  return { account: a, opening: normal(a, opening), closing: normal(a, run), rows };
}

async function trialBalance(ctx, { to } = {}) {
  const tenantId = asBooks(ctx);
  await ensureChart(tenantId);
  const t = to ? day(to, 'As on') : new Date();
  const accounts = await LedgerAccount.find({ rootAccountId: tenantId }).sort({ code: 1 }).lean();
  const bal = await balances(tenantId, { to: t });
  let debit = 0;
  let credit = 0;
  const rows = [];
  for (const a of accounts) {
    const net = (a.openingBalance || 0) + (bal.get(String(a._id))?.net || 0);
    if (!net) continue;
    rows.push({ accountId: a._id, code: a.code, name: a.name, type: a.type, group: a.group, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 });
    if (net > 0) debit += net;
    else credit -= net;
  }
  return { asOn: t, rows, debit, credit, balanced: debit === credit };
}

/** Income and expenditure for a period, with the budget beside each line when a year is given. */
async function incomeAndExpenditure(ctx, { from, to, year } = {}) {
  const tenantId = asBooks(ctx);
  await ensureChart(tenantId);
  let f;
  let t;
  if (year) ({ from: f, to: t } = yearRange(year));
  else {
    f = from ? day(from, 'From') : yearRange(financialYear(new Date())).from;
    t = to ? day(to, 'To') : new Date();
  }
  const accounts = await LedgerAccount.find({ rootAccountId: tenantId, type: { $in: ['income', 'expense'] } }).sort({ code: 1 }).lean();
  const bal = await balances(tenantId, { from: f, to: t });
  const budgets = new Map(year ? (await Budget.find({ rootAccountId: tenantId, year }).lean()).map((b) => [String(b.accountId), b.amount]) : []);
  const side = (type) =>
    accounts
      .filter((a) => a.type === type)
      .map((a) => ({ accountId: a._id, code: a.code, name: a.name, group: a.group, amount: normal(a, bal.get(String(a._id))?.net || 0), budget: budgets.has(String(a._id)) ? budgets.get(String(a._id)) : null }))
      .filter((r) => r.amount || r.budget);
  const income = side('income');
  const expense = side('expense');
  const ti = income.reduce((s, r) => s + r.amount, 0);
  const te = expense.reduce((s, r) => s + r.amount, 0);
  return { from: f, to: t, year: year || null, income, expense, totalIncome: ti, totalExpense: te, surplus: ti - te };
}

async function balanceSheet(ctx, { to } = {}) {
  const tenantId = asBooks(ctx);
  await ensureChart(tenantId);
  const t = to ? day(to, 'As on') : new Date();
  const accounts = await LedgerAccount.find({ rootAccountId: tenantId }).sort({ code: 1 }).lean();
  const bal = await balances(tenantId, { to: t });
  const amount = (a) => normal(a, (a.openingBalance || 0) + (bal.get(String(a._id))?.net || 0));
  const part = (type) => accounts.filter((a) => a.type === type).map((a) => ({ accountId: a._id, code: a.code, name: a.name, group: a.group, amount: amount(a) })).filter((r) => r.amount);
  const assets = part('asset');
  const liabilities = part('liability');
  const funds = part('equity');
  // Everything earned less everything spent to date sits in the funds as the surplus.
  const surplus = accounts.filter((a) => a.type === 'income').reduce((s, a) => s + amount(a), 0) - accounts.filter((a) => a.type === 'expense').reduce((s, a) => s + amount(a), 0);
  const sum = (rows) => rows.reduce((s, r) => s + r.amount, 0);
  const totalAssets = sum(assets);
  const totalLiabilities = sum(liabilities) + sum(funds) + surplus;
  return { asOn: t, assets, liabilities, funds, surplus, totalAssets, totalLiabilities, balanced: totalAssets === totalLiabilities };
}

async function dayBook(ctx, { date } = {}) {
  const tenantId = asBooks(ctx);
  const d = day(date || new Date());
  const entries = await JournalEntry.find({ rootAccountId: tenantId, date: d }).sort({ number: 1 }).lean();
  const names = new Map((await LedgerAccount.find({ rootAccountId: tenantId, _id: { $in: [...new Set(entries.flatMap((e) => e.lines.map((l) => String(l.accountId))))] } }).select('code name').lean()).map((a) => [String(a._id), a]));
  return { date: d, entries: entries.map((e) => ({ ...e, lines: e.lines.map((l) => ({ ...l, account: names.get(String(l.accountId)) || null })) })), total: entries.reduce((s, e) => s + e.total, 0) };
}

// ═════════ Budgets ═════════

async function getBudgets(ctx, { year } = {}) {
  const tenantId = asBooks(ctx);
  const y = year || financialYear(new Date());
  yearRange(y);
  return Budget.find({ rootAccountId: tenantId, year: y }).lean();
}

async function saveBudgets(ctx, { year, lines = [] } = {}) {
  const tenantId = asBooks(ctx);
  if (!isAdmin(ctx)) throw httpError(403, 'Only the school admin sets the budget');
  yearRange(year);
  const ids = lines.map((l) => oid(l.accountId, 'account'));
  const ok = new Set((await LedgerAccount.find({ rootAccountId: tenantId, _id: { $in: ids }, type: { $in: ['income', 'expense'] } }).select('_id').lean()).map((a) => String(a._id)));
  let saved = 0;
  for (const l of lines) {
    if (!ok.has(String(l.accountId))) continue;
    const n = Number(l.amount);
    if (l.amount === null || l.amount === '' || n === 0) {
      await Budget.deleteOne({ rootAccountId: tenantId, year, accountId: oid(l.accountId) });
      continue;
    }
    if (!Number.isInteger(n) || n < 0) throw httpError(400, 'Budget amounts are whole paise');
    await Budget.findOneAndUpdate({ rootAccountId: tenantId, year, accountId: oid(l.accountId) }, { $set: { amount: n }, $setOnInsert: { rootAccountId: tenantId, accountId: oid(l.accountId), year } }, { upsert: true });
    saved += 1;
  }
  await audit(ctx, tenantId, 'accounts.budget', tenantId, 'accounts.budget.saved', { year, saved });
  return getBudgets(ctx, { year });
}

// ═════════ CSV ═════════

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const rs = (p) => (p / 100).toFixed(2);
const csv = (rows) => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

async function reportCsv(ctx, report, query = {}) {
  const tenantId = asBooks(ctx);
  let rows;
  if (report === 'trial-balance') {
    const tb = await trialBalance(ctx, query);
    rows = [['Code', 'Account', 'Type', 'Debit', 'Credit'], ...tb.rows.map((r) => [r.code, r.name, r.type, rs(r.debit), rs(r.credit)]), ['', 'Total', '', rs(tb.debit), rs(tb.credit)]];
  } else if (report === 'income-expenditure') {
    const ie = await incomeAndExpenditure(ctx, query);
    rows = [['Side', 'Code', 'Account', 'Amount', 'Budget'], ...ie.income.map((r) => ['Income', r.code, r.name, rs(r.amount), r.budget === null ? '' : rs(r.budget)]), ...ie.expense.map((r) => ['Expenditure', r.code, r.name, rs(r.amount), r.budget === null ? '' : rs(r.budget)]), ['', '', 'Surplus', rs(ie.surplus), '']];
  } else if (report === 'balance-sheet') {
    const bs = await balanceSheet(ctx, query);
    rows = [['Side', 'Code', 'Account', 'Amount'], ...bs.funds.map((r) => ['Funds', r.code, r.name, rs(r.amount)]), ['Funds', '', 'Surplus to date', rs(bs.surplus)], ...bs.liabilities.map((r) => ['Liabilities', r.code, r.name, rs(r.amount)]), ...bs.assets.map((r) => ['Assets', r.code, r.name, rs(r.amount)])];
  } else if (report === 'ledger') {
    const l = await ledger(ctx, query.accountId, query);
    rows = [['Date', 'Voucher', 'Narration', 'Against', 'Debit', 'Credit', 'Balance'], ['', '', 'Opening balance', '', '', '', rs(l.opening)], ...l.rows.map((r) => [r.date.toISOString().slice(0, 10), r.number, r.narration, r.against, rs(r.debit), rs(r.credit), rs(r.balance)])];
  } else if (report === 'vouchers') {
    // The audit trail: every voucher, who made it, where it came from and what reversed it.
    const filter = { rootAccountId: tenantId };
    if (query.from || query.to) filter.date = { ...(query.from ? { $gte: day(query.from, 'From') } : {}), ...(query.to ? { $lte: day(query.to, 'To') } : {}) };
    const entries = await JournalEntry.find(filter).sort({ date: 1, number: 1 }).limit(50000).lean();
    const accts = new Map((await LedgerAccount.find({ rootAccountId: tenantId }).select('code name').lean()).map((a) => [String(a._id), a]));
    const byId = new Map(entries.map((e) => [String(e._id), e.number]));
    const User = require('../../models/user.model');
    const users = new Map((await User.find({ _id: { $in: [...new Set(entries.map((e) => String(e.createdBy || '')).filter(Boolean))] } }).select('firstName lastName').lean()).map((x) => [String(x._id), `${x.firstName || ''} ${x.lastName || ''}`.trim()]));
    rows = [['Date', 'Voucher', 'Kind', 'Narration', 'Account code', 'Account', 'Debit', 'Credit', 'Source', 'Made by', 'Entered at', 'Reversal of', 'Reversed by']];
    for (const e of entries) {
      for (const l of e.lines) {
        const a = accts.get(String(l.accountId));
        rows.push([e.date.toISOString().slice(0, 10), e.number, inWords(e.kind), e.narration, a?.code, a?.name, rs(l.debit), rs(l.credit), inWords(e.source?.type || 'manual'), users.get(String(e.createdBy)) || (e.createdBy ? '' : 'Automatic'), e.createdAt?.toISOString(), e.reversalOf ? byId.get(String(e.reversalOf)) || String(e.reversalOf) : '', e.reversedBy ? byId.get(String(e.reversedBy)) || String(e.reversedBy) : '']);
      }
    }
  } else if (report === 'gst-summary') {
    // Required here because the expenses service itself uses the books.
    const g = await require('./expenses.service').gstSummary(ctx, query);
    rows = [['Side', 'Rate %', 'Taxable', 'GST', 'Claimable', 'Bills'], ...g.output.map((r) => ['Collected on fees', r.rate, rs(r.taxable), rs(r.gst), '', '']), ...g.input.map((r) => ['Paid on bills', r.rate, rs(r.taxable), rs(r.gst), rs(r.claimable), r.bills]), ['GST to pay', '', '', rs(g.payable), '', '']];
  } else throw httpError(404, 'No such report');
  await audit(ctx, tenantId, 'accounts.report', tenantId, 'accounts.report.exported', { report, query: { from: query.from, to: query.to, year: query.year } });
  return { filename: `${report}.csv`, text: csv(rows) };
}

module.exports = {
  DEFAULT_CHART,
  asBooks,
  isAdmin,
  day,
  financialYear,
  yearRange,
  settingsOf,
  ensureChart,
  accountByKey,
  post,
  reverse,
  balances,
  getSettings,
  saveSettings,
  listAccounts,
  saveAccount,
  createVoucher,
  reverseVoucher,
  listVouchers,
  ledger,
  trialBalance,
  incomeAndExpenditure,
  balanceSheet,
  dayBook,
  getBudgets,
  saveBudgets,
  reportCsv,
  httpError,
  oid,
  audit,
  csv,
  rs,
};
