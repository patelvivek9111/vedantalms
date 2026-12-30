// Payroll: structures, a month's run with loss of pay, PF / ESI / PT / TDS, locking, bank and statutory files, staff payslips.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@payroll.example.com';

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
  for (const m of ['staffRecord', 'staffAttendance', 'staffLeave', 'appraisal', 'hrSettings']) models[m] = require(`../../../models/hr/${m}.model`);
  for (const m of ['payrollSettings', 'salaryStructure', 'payrollRun', 'payslip']) models[m] = require(`../../../models/payroll/${m}.model`);
  for (const m of ['ledgerAccount', 'journalEntry', 'accountsSettings']) models[m] = require(`../../../models/accounts/${m}.model`);
  models.counter = require('../../../models/sis/sisCounter.model');
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@payroll\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.accountant = await makeUser('accounts', 'accountant');
  u.teacher = await makeUser('teacher', 'teacher');
  u.other = await makeUser('other', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@payroll\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const R = (rupees) => rupees * 100;

describe('Statutory rules', () => {
  const st = require('../../../services/payroll/statutory');
  it('works out income tax under the new regime with the rebate and cess', () => {
    expect(st.annualTax(R(1200000) + R(75000), { regime: 'new' }).tax).toBe(0);
    expect(st.annualTax(R(1250000) + R(75000), { regime: 'new' }).tax).toBe(R(52000));
    expect(st.annualTax(R(2000000) + R(75000), { regime: 'new' }).tax).toBe(R(208000));
  });
});

describe('Payroll', () => {
  it('runs a month with loss of pay, statutory deductions, locking and files', async () => {
    const acc = as(u.accountant.token);
    const off = as(u.office.token);
    expect((await off.get('/api/hr/payroll/settings')).status).toBe(403);
    expect((await as(u.teacher.token).get('/api/hr/payroll/runs')).status).toBe(403);
    expect((await off.get('/api/hr/payroll/suggest?gross=3000000')).status).toBe(403);

    const set = await acc.put('/api/hr/payroll/settings').send({ pt: { state: 'maharashtra' }, bank: { debitAccount: '5555' } });
    expect(set.status).toBe(200);
    expect(set.body.data.pt.state).toBe('maharashtra');

    const t = (await off.post('/api/hr/staff').send({ userId: u.teacher.user._id, designation: 'TGT', joiningDate: '2024-06-01', gender: 'male' })).body.data;
    const d = (await off.post('/api/hr/staff').send({ userId: u.other.user._id, designation: 'Driver', joiningDate: '2024-06-01' })).body.data;
    await acc.patch(`/api/hr/staff/${t._id}`).send({ bank: { accountNumber: '123456789012', ifsc: 'SBIN0001234' }, ids: { uan: '100200300400' } });

    const sug = await acc.get('/api/hr/payroll/suggest?gross=3000000');
    expect(sug.body.data.reduce((a, c) => a + c.amount, 0)).toBe(R(30000));
    const tpl = await acc.post('/api/hr/payroll/structures').send({ name: 'TGT', components: sug.body.data });
    expect(tpl.status).toBe(201);
    expect((await acc.post('/api/hr/payroll/structures').send({ staffId: t._id, effectiveFrom: '2026-04', components: sug.body.data })).status).toBe(201);
    expect((await acc.post('/api/hr/payroll/structures').send({ staffId: d._id, effectiveFrom: '2026-04', components: [{ code: 'BASIC', name: 'Basic', amount: R(15000), pfWage: true }] })).status).toBe(201);
    const list = await acc.get('/api/hr/payroll/structures');
    expect(list.body.data.templates).toHaveLength(1);
    expect(list.body.data.staff.find((x) => x.staff._id === t._id).monthlyGross).toBe(R(30000));

    // Two days absent in November 2026 (25 working days: Sundays off).
    await off.put('/api/hr/register').send({ date: '2026-11-10', entries: [{ staffId: t._id, status: 'absent' }] });
    await off.put('/api/hr/register').send({ date: '2026-11-11', entries: [{ staffId: t._id, status: 'absent' }] });

    const run = await acc.post('/api/hr/payroll/runs').send({ month: '2026-11' });
    expect(run.status).toBe(200);
    expect(run.body.data.run.totals.count).toBe(2);
    const runId = run.body.data.run._id;
    const slips = (await acc.get(`/api/hr/payroll/runs/${runId}`)).body.data.payslips;
    const ts = slips.find((p) => p.staffId === t._id);
    expect(ts.days).toMatchObject({ working: 25, paid: 23, lop: 2 });
    expect(ts.gross).toBe(R(27600));
    const ded = Object.fromEntries(ts.deductions.map((x) => [x.code, x.amount]));
    expect(ded.PF).toBe(R(1987));
    expect(ded.PT).toBe(R(200));
    expect(ded.ESI).toBeUndefined();
    expect(ded.TDS).toBeUndefined();
    expect(ts.net).toBe(R(27600 - 1987 - 200));
    const ds = slips.find((p) => p.staffId === d._id);
    expect(ds.gross).toBe(R(15000));
    expect(ds.statutory.esiEmployee).toBe(R(113));
    expect(ds.statutory.esiEmployer).toBe(R(488));

    const adj = await acc.patch(`/api/hr/payroll/payslips/${ts._id}`).send({ adjustments: [{ name: 'Exam duty', kind: 'earning', amount: R(1000) }], tdsOverride: R(500) });
    expect(adj.status).toBe(200);
    expect(adj.body.data.gross).toBe(R(28600));
    expect(adj.body.data.statutory.tds).toBe(R(500));

    expect((await acc.get(`/api/hr/payroll/runs/${runId}/bank-file`)).status).toBe(409);
    expect((await acc.post(`/api/hr/payroll/runs/${runId}/lock`)).status).toBe(403);
    expect((await as(u.teacher.token).get('/api/hr/payslips/mine')).body.data).toHaveLength(0);
    const admin = as(u.admin.token);
    expect((await admin.post(`/api/hr/payroll/runs/${runId}/lock`)).status).toBe(200);
    expect((await acc.patch(`/api/hr/payroll/payslips/${ts._id}`).send({ note: 'x' })).status).toBe(409);
    // Locking posts the month to the books: salaries and employer share as expenses, net pay and deductions as dues.
    const pj = await models.journalEntry.findOne({ rootAccountId: rootA._id, 'source.type': 'payroll' }).lean();
    expect(pj.lines.reduce((s2, l) => s2 + l.debit, 0)).toBe(pj.lines.reduce((s2, l) => s2 + l.credit, 0));
    expect(pj.date.toISOString().slice(0, 10)).toBe('2026-11-30');
    const payable = await models.ledgerAccount.findOne({ rootAccountId: rootA._id, key: 'salary_payable' }).lean();
    const lockedRun = (await acc.get(`/api/hr/payroll/runs/${runId}`)).body.data.run;
    expect(pj.lines.find((l) => String(l.accountId) === String(payable._id)).credit).toBe(lockedRun.totals.net);
    expect((await acc.post('/api/hr/payroll/runs').send({ month: '2026-11' })).status).toBe(409);
    expect((await acc.post('/api/hr/payroll/structures').send({ staffId: t._id, effectiveFrom: '2026-11', components: sug.body.data })).status).toBe(409);

    const bank = await acc.get(`/api/hr/payroll/runs/${runId}/bank-file`);
    expect(bank.body.data.text).toContain('5555,teacher T,123456789012,SBIN0001234,');
    expect(bank.body.data.missing).toEqual(['other T']);
    const ecr = await acc.get(`/api/hr/payroll/runs/${runId}/pf-file`);
    expect(ecr.body.data.text.split('#~#')[0]).toBe('100200300400');
    expect(ecr.body.data.missing).toEqual(['other T']);
    const esi = await acc.get(`/api/hr/payroll/runs/${runId}/esi-file`);
    expect(esi.body.data.missing).toEqual(['other T']);
    expect((await acc.get(`/api/hr/payroll/runs/${runId}/register-file`)).body.data.text).toContain('Exam duty');

    const heading = await as(u.teacher.token).get('/api/hr/payslips/letterhead');
    expect(heading.status).toBe(200);
    expect(heading.body.data.name).toBeTruthy();
    const mine = await as(u.teacher.token).get('/api/hr/payslips/mine');
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0].staff.bankAccount).toBe('••••9012');
    expect((await acc.post(`/api/hr/payroll/runs/${runId}/paid`).send({ paidOn: '2026-12-01', reference: 'UTR1' })).body.data.status).toBe('paid');
    const sp = await models.journalEntry.findOne({ rootAccountId: rootA._id, 'source.type': 'salary_payment' }).lean();
    expect(sp.total).toBe(lockedRun.totals.net);
  });
});
