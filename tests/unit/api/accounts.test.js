// The books: chart, automatic postings from fees and bills, vouchers, closing, reports, budgets, GST, bank reconciliation, audit checks.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@accounts.example.com';
const YEAR = '2027-28';
const iso = (d) => d.toISOString().slice(0, 10);
const daysFromNow = (n) => iso(new Date(Date.now() + n * 86400000));

let app;
let User;
let models;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put') };
};

async function makeUser(name, role) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${name}${DOMAIN}`, password: PW });
  return { user, token: res.body.token };
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  models = {};
  for (const m of ['studentRecord', 'guardian', 'guardianLink', 'feeSettings', 'feeHead', 'feeStructure', 'feeConcession', 'feeDemand', 'feePayment', 'feeOrder', 'feeHold', 'sisCounter']) {
    models[m] = require(`../../../models/sis/${m}.model`);
  }
  for (const m of ['ledgerAccount', 'journalEntry', 'expense', 'budget', 'bankStatementLine', 'accountsSettings']) models[m] = require(`../../../models/accounts/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  await Promise.all([User.deleteMany({ email: /@accounts\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.admin = await makeUser('admin', 'admin');
  u.acct = await makeUser('acct', 'accountant');
  u.office = await makeUser('office', 'registrar');
  u.teacher = await makeUser('teacher', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@accounts\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

/** Class 4: Asha and her younger brother Ravi (class 2 is not billed); tuition ₹10,000 + transport ₹2,000 (18% GST). */
async function setup() {
  const t = { rootAccountId: rootA._id, accountId: rootA._id };
  const asha = await models.studentRecord.create({ ...t, admissionNumber: 'F-1', firstName: 'Asha', classLevel: '4', section: 'A' });
  const ravi = await models.studentRecord.create({ ...t, admissionNumber: 'F-2', firstName: 'Ravi', classLevel: '4', section: 'B' });
  const mom = await models.guardian.create({ ...t, firstName: 'Mom', email: `mom${DOMAIN}`, userId: u.parent.user._id });
  for (const s of [asha, ravi]) await models.guardianLink.create({ ...t, studentId: s._id, guardianId: mom._id, relationship: 'mother', isFeePayer: true });
  const a = as(u.acct.token);
  const tuition = (await a.post('/api/fees/heads').send({ name: 'Tuition' })).body.data;
  const transport = (await a.post('/api/fees/heads').send({ name: 'Transport', gstRate: 18 })).body.data;
  const structure = await a.post('/api/fees/structures').send({
    name: 'Class 4', academicYear: YEAR, classLevels: ['4'],
    instalments: [
      { label: 'Term 1', dueDate: daysFromNow(-10), lines: [{ feeHeadId: tuition._id, amount: 600000 }, { feeHeadId: transport._id, amount: 100000 }] },
      { label: 'Term 2', dueDate: daysFromNow(60), lines: [{ feeHeadId: tuition._id, amount: 400000 }, { feeHeadId: transport._id, amount: 100000 }] },
    ],
    lateFee: { mode: 'per_day', amount: 1000, graceDays: 5, cap: 20000 },
  });
  expect(structure.status).toBe(201);
  return { asha, ravi, tuition, transport, structure: structure.body.data };
}

const R = (rupees) => rupees * 100;

const keyed = async (key) => models.ledgerAccount.findOne({ rootAccountId: rootA._id, key }).lean();
const linesOf = async (entry) => {
  const accts = new Map((await models.ledgerAccount.find({ rootAccountId: rootA._id }).lean()).map((x) => [String(x._id), x.key || x.code]));
  return Object.fromEntries(entry.lines.map((l) => [accts.get(String(l.accountId)), l.debit - l.credit]));
};

describe('Books', () => {
  it('posts fee receipts on their own and reverses a cancelled one', async () => {
    const { asha, structure } = await setup();
    const a = as(u.acct.token);
    expect((await as(u.office.token).get('/api/accounts/chart')).status).toBe(403);
    expect((await as(u.teacher.token).get('/api/accounts/reports/trial-balance')).status).toBe(403);
    expect((await as(u.parent.token).get('/api/accounts/chart')).status).toBe(403);
    await a.post(`/api/fees/structures/${structure._id}/apply`);
    const pay = (await a.post('/api/fees/payments').send({ studentId: asha._id, amount: 718000, mode: 'cash', payerName: 'Mom' })).body.data;
    const receiptId = pay.payment?._id || pay._id;
    const entry = await models.journalEntry.findOne({ rootAccountId: rootA._id, 'source.type': 'fee_receipt' }).lean();
    expect(entry).toBeTruthy();
    expect(entry.source.id).toBe(String(receiptId));
    const l = await linesOf(entry);
    expect(l.cash).toBe(718000);
    expect(l.late_fee_income).toBe(-5000);
    expect(l.gst_output).toBeLessThan(0);
    expect(l.fee_income).toBe(-(718000 - 5000) - l.gst_output);

    const tb = (await a.get('/api/accounts/reports/trial-balance')).body.data;
    expect(tb.balanced).toBe(true);
    expect(tb.debit).toBe(718000);

    expect((await a.post(`/api/fees/payments/${receiptId}/void`).send({ status: 'cancelled', reason: 'Wrong student' })).status).toBe(200);
    const rev = await models.journalEntry.findOne({ rootAccountId: rootA._id, 'source.type': 'fee_receipt_void' }).lean();
    expect(String(rev.reversalOf)).toBe(String(entry._id));
    const cash = await keyed('cash');
    const ledger = (await a.get(`/api/accounts/chart/${cash._id}/ledger`)).body.data;
    expect(ledger.closing).toBe(0);
    expect(ledger.rows).toHaveLength(2);
    // Running it again adds nothing.
    expect((await as(u.admin.token).post('/api/accounts/post-missing')).body.data).toEqual({ receipts: 0, cancelled: 0, payroll: 0, salaryPayments: 0 });
    expect((await a.post('/api/accounts/post-missing')).status).toBe(403);
    const audit = (await a.get('/api/accounts/reports/audit?from=2026-04-01&to=2027-03-31')).body.data;
    expect(audit.allClear).toBe(true);
    expect(audit.fees.receipts).toBe(1);
  });

  it('takes bills with GST and TDS, manual vouchers, closing, budgets, reports and bank reconciliation', async () => {
    const a = as(u.acct.token);
    const admin = as(u.admin.token);
    const chart = (await a.get('/api/accounts/chart')).body.data;
    const byCode = (c) => chart.find((x) => x.code === c);
    const bank = await keyed('bank');
    const capital = await keyed('capital');

    // Opening money in the bank.
    const v = await a.post('/api/accounts/vouchers').send({ date: '2026-11-01', narration: 'Trust fund', lines: [{ accountId: bank._id, debit: R(500000) }, { accountId: capital._id, credit: R(500000) }] });
    expect(v.status).toBe(201);
    expect(v.body.data.number).toMatch(/^JV\/2627\/\d{5}$/);
    expect((await a.post('/api/accounts/vouchers').send({ date: '2026-11-01', lines: [{ accountId: bank._id, debit: 100 }, { accountId: capital._id, credit: 99 }] })).body.code).toBe('UNBALANCED');

    const repairs = byCode('5120');
    const bill = await a.post('/api/accounts/expenses').send({ date: '2026-11-05', vendor: 'Sharma Electricals', vendorGstin: '27ABCDE1234F1Z5', billNumber: 'B-77', accountId: repairs._id, amount: R(10000), gstRate: 18, tdsDeducted: R(200), mode: 'bank_transfer', reference: 'UTR9001' });
    expect(bill.status).toBe(201);
    const bj = await models.journalEntry.findOne({ rootAccountId: rootA._id, _id: bill.body.data.journalId }).lean();
    const bl = await linesOf(bj);
    expect(bl['5120']).toBe(R(11800));
    expect(bl.bank).toBe(-R(11600));
    expect(bl.tds_payable).toBe(-R(200));
    expect((await a.post('/api/accounts/expenses').send({ vendor: 'X', accountId: bank._id, amount: 100 })).status).toBe(400);

    const gst = (await a.get('/api/accounts/reports/gst?from=2026-11-01&to=2026-11-30')).body.data;
    expect(gst.input).toEqual([expect.objectContaining({ rate: 18, gst: R(1800), claimable: 0, bills: 1 })]);

    // Budget and income and expenditure.
    expect((await a.put('/api/accounts/budgets').send({ year: '2026-27', lines: [{ accountId: repairs._id, amount: R(50000) }] })).status).toBe(403);
    expect((await admin.put('/api/accounts/budgets').send({ year: '2026-27', lines: [{ accountId: repairs._id, amount: R(50000) }] })).body.data).toHaveLength(1);
    const ie = (await a.get('/api/accounts/reports/income-expenditure?year=2026-27')).body.data;
    expect(ie.expense).toEqual([expect.objectContaining({ code: '5120', amount: R(11800), budget: R(50000) })]);
    expect(ie.surplus).toBe(-R(11800));
    const bs = (await a.get('/api/accounts/reports/balance-sheet')).body.data;
    expect(bs.balanced).toBe(true);
    expect(bs.totalAssets).toBe(R(500000 - 11600));

    // Bank statement: the transfer in, the bill out, and bank charges the books do not have yet.
    const csv = ['Bank statement for account 1234', 'Txn Date,Description,Ref No./Cheque No.,Withdrawal Amt.,Deposit Amt.,Balance', '01/11/2026,BY TRANSFER TRUST,,,"5,00,000.00","5,00,000.00"', '06-Nov-2026,NEFT SHARMA ELEC,UTR9001,"11,600.00",,"4,88,400.00"', '30/11/2026,CHARGES,,59.00,,"4,88,341.00"'].join('\n');
    const imp = await a.post('/api/accounts/bank/statement').send({ bankAccountId: bank._id, csv });
    expect(imp.body.data).toMatchObject({ added: 3, matched: 2 });
    expect((await a.post('/api/accounts/bank/statement').send({ bankAccountId: bank._id, csv })).body.data).toMatchObject({ added: 0, skipped: 3 });
    let rec = (await a.get('/api/accounts/bank')).body.data;
    expect(rec.unmatchedStatement).toHaveLength(1);
    expect(rec.statementBalance).toBe(R(488341));
    const charges = await keyed('bank_charges');
    expect((await a.post(`/api/accounts/bank/lines/${rec.unmatchedStatement[0]._id}/post`).send({ accountId: charges._id })).status).toBe(201);
    rec = (await a.get('/api/accounts/bank')).body.data;
    expect(rec.unmatchedStatement).toHaveLength(0);
    expect(rec.bookBalance).toBe(rec.statementBalance);

    // Closing November: only the admin; then nothing can be dated in it.
    expect((await a.put('/api/accounts/settings').send({ closedUpTo: '2026-11-30' })).status).toBe(403);
    expect((await admin.put('/api/accounts/settings').send({ closedUpTo: '2026-11-30' })).status).toBe(200);
    expect((await a.post('/api/accounts/vouchers').send({ date: '2026-11-20', lines: [{ accountId: bank._id, debit: 100 }, { accountId: capital._id, credit: 100 }] })).body.code).toBe('PERIOD_CLOSED');
    // Cancelling the bill reverses it in the open period.
    expect((await a.post(`/api/accounts/expenses/${bill.body.data._id}/cancel`).send({ reason: 'Duplicate' })).status).toBe(200);
    const revd = await models.journalEntry.findOne({ rootAccountId: rootA._id, reversalOf: bj._id }).lean();
    expect(revd.date.toISOString().slice(0, 10) >= '2026-12-01').toBe(true);
    // Automatic postings are undone at their source, not here (except by the admin).
    expect((await a.post(`/api/accounts/vouchers/${v.body.data._id}/reverse`).send({ reason: 'Test' })).status).toBe(200);
    expect((await a.post(`/api/accounts/vouchers/${v.body.data._id}/reverse`).send({ reason: 'Again' })).status).toBe(409);

    const tbCsv = await a.get('/api/accounts/reports/trial-balance.csv');
    expect(tbCsv.status).toBe(200);
    expect(tbCsv.text).toContain('Bank account');
    const gstCsv = await a.get('/api/accounts/reports/gst-summary.csv').query({ from: '2026-04-01', to: '2027-03-31' });
    expect(gstCsv.status).toBe(200);
    expect(gstCsv.text).toContain('GST to pay');
    const trail = await a.get('/api/accounts/reports/vouchers.csv');
    expect(trail.text).toContain('Reversal of');
    expect((await a.get('/api/accounts/reports/nothing.csv')).status).toBe(404);
  });
});
