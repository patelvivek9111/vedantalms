// Staff records (bank details kept to the admin and accountant), staff register, leave with balances, and appraisals.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@hrstaff.example.com';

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
  models.counter = require('../../../models/sis/sisCounter.model');
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@hrstaff\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.accountant = await makeUser('accounts', 'accountant');
  u.teacher = await makeUser('teacher', 'teacher');
  u.other = await makeUser('other', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@hrstaff\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

describe('Staff records', () => {
  it('keeps bank and statutory details to the admin and accountant, and lets staff see their own', async () => {
    const off = as(u.office.token);
    const made = await off.post('/api/hr/staff').send({ userId: u.teacher.user._id, designation: 'TGT Maths', joiningDate: '2024-06-01', bank: { accountNumber: '12345678901' } });
    expect(made.status).toBe(201);
    expect(made.body.data.employeeCode).toBe('EMP0001');
    expect(made.body.data.firstName).toBe('teacher');
    expect(made.body.data.bank).toBeUndefined();
    const id = made.body.data._id;
    expect((await off.patch(`/api/hr/staff/${id}`).send({ bank: { accountNumber: '999999' } })).status).toBe(403);
    const acc = as(u.accountant.token);
    const bad = await acc.patch(`/api/hr/staff/${id}`).send({ bank: { ifsc: 'NOTVALID' } });
    expect(bad.status).toBe(400);
    const ok = await acc.patch(`/api/hr/staff/${id}`).send({ bank: { accountNumber: '1234 5678 9012', ifsc: 'sbin0001234' }, ids: { pan: 'abcde1234f', aadhaar: '1234 5678 9012' }, designation: 'Hacked' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ designation: 'TGT Maths', bank: { accountNumber: '123456789012', ifsc: 'SBIN0001234' }, ids: { pan: 'ABCDE1234F', aadhaarLast4: '9012' } });
    expect((await off.get(`/api/hr/staff/${id}`)).body.data.ids).toBeUndefined();
    const me = await as(u.teacher.token).get('/api/hr/me');
    expect(me.status).toBe(200);
    expect(me.body.data.staff.bank.accountNumber).toBe('••••9012');
    expect((await as(u.other.token).get(`/api/hr/staff/${id}`)).status).toBe(403);
    expect((await as(u.other.token).get('/api/hr/staff')).status).toBe(403);
    expect((await as(u.parent.token).get('/api/hr/staff')).status).toBe(403);
    // Other suites may leave staff logins behind in the shared school, so count what is there.
    const staffLogins = await User.countDocuments({ rootAccountId: rootA._id, role: { $in: ['admin', 'registrar', 'accountant', 'teacher'] } }).setOptions({ skipTenantScope: true });
    const linked = await models.staffRecord.countDocuments({ rootAccountId: rootA._id, userId: { $ne: null } });
    const fill = await off.post('/api/hr/staff/from-logins');
    expect(fill.body.data.added).toBe(staffLogins - linked);
    expect(fill.body.data.added).toBeGreaterThanOrEqual(4);
    expect((await off.post('/api/hr/staff/from-logins')).body.data.added).toBe(0);
    const doc = await off.post(`/api/hr/staff/${id}/documents`).send({ type: 'PAN card', status: 'verified' });
    expect(doc.body.data.documents).toEqual([expect.objectContaining({ type: 'PAN card', status: 'verified' })]);
  });
});

describe('Staff register and leave', () => {
  it('counts leave balances, routes approval to the Office, and feeds payroll days', async () => {
    const off = as(u.office.token);
    await as(u.admin.token).put('/api/hr/settings').send({ weeklyOff: [0], holidays: [{ date: '2026-11-24', name: 'Founders Day' }] });
    const t = (await off.post('/api/hr/staff').send({ userId: u.teacher.user._id })).body.data;
    const tea = as(u.teacher.token);
    // Mon 23 Nov to Wed 25 Nov 2026 has a holiday on the 26th: 2 days.
    const req = await tea.post('/api/hr/leave').send({ typeCode: 'CL', from: '2026-11-23', to: '2026-11-25', reason: 'Family function' });
    expect(req.status).toBe(201);
    expect(req.body.data.days).toBe(2);
    expect((await tea.post('/api/hr/leave').send({ typeCode: 'CL', from: '2026-11-25', reason: 'Again' })).status).toBe(409);
    expect((await tea.post('/api/hr/leave').send({ typeCode: 'CL', from: '2026-12-01', to: '2026-12-28', reason: 'Long' })).body.code).toBe('NO_BALANCE');
    expect((await tea.post(`/api/hr/leave/${req.body.data._id}`).send({ status: 'approved' })).status).toBe(403);
    expect((await off.post(`/api/hr/leave/${req.body.data._id}`).send({ status: 'approved' })).status).toBe(200);
    const unpaid = await tea.post('/api/hr/leave').send({ typeCode: 'LOP', from: '2026-11-27', reason: 'Personal' });
    await off.post(`/api/hr/leave/${unpaid.body.data._id}`).send({ status: 'approved' });
    const me = (await tea.get('/api/hr/me?month=2026-11')).body.data;
    expect(me.balances.types.find((x) => x.code === 'CL')).toMatchObject({ used: 2, left: 10 });

    const reg = await off.get('/api/hr/register?date=2026-11-23');
    expect(reg.body.data.rows.find((r) => r.staff._id === t._id)).toMatchObject({ status: 'leave', onLeave: true });
    expect((await tea.get('/api/hr/register')).status).toBe(403);
    await off.put('/api/hr/register').send({ date: '2026-11-26', entries: [{ staffId: t._id, status: 'absent' }] });
    await off.put('/api/hr/register').send({ date: '2026-11-25', entries: [{ staffId: t._id, status: 'present' }] });
    // November 2026: 30 days, 5 Sundays, 1 holiday = 24 working days. CL on the 23rd (the 25th was marked
    // present, so that day counts as worked), LOP on the 27th, absent on the 26th.
    const m = (await as(u.accountant.token).get(`/api/hr/staff/${t._id}/month?month=2026-11`)).body.data;
    expect(m).toMatchObject({ workingDays: 24, paidLeave: 1, unpaidLeave: 1, absent: 1, lopDays: 2, paidDays: 22 });
  });
});

describe('Appraisals', () => {
  it('runs self-review, then the admin rates and shares, and hides ratings until shared', async () => {
    const off = as(u.office.token);
    await off.post('/api/hr/staff').send({ userId: u.teacher.user._id });
    const ad = as(u.admin.token);
    expect((await off.post('/api/hr/appraisals/start').send({ year: '2026-27' })).status).toBe(403);
    expect((await ad.post('/api/hr/appraisals/start').send({ year: '2026-27' })).body.data.started).toBe(1);
    const a = (await ad.get('/api/hr/appraisals?year=2026-27')).body.data[0];
    expect(a.criteria).toHaveLength(6);
    const tea = as(u.teacher.token);
    expect((await tea.patch(`/api/hr/appraisals/${a._id}`).send({ submit: true })).status).toBe(400);
    const self = await tea.patch(`/api/hr/appraisals/${a._id}`).send({ criteria: a.criteria.map((c) => ({ _id: c._id, self: 4, reviewer: 1 })), selfNote: 'Good year', submit: true });
    expect(self.status).toBe(200);
    expect(self.body.data.criteria.every((c) => c.reviewer === null)).toBe(true);
    expect((await as(u.other.token).patch(`/api/hr/appraisals/${a._id}`).send({ selfNote: 'x' })).status).toBe(403);
    const rated = await ad.patch(`/api/hr/appraisals/${a._id}`).send({ criteria: a.criteria.map((c, i) => ({ _id: c._id, reviewer: i === 0 ? 5 : 3 })), reviewerNote: 'Well done' });
    expect(rated.body.data.score).toBe(3.6);
    expect((await tea.get('/api/hr/me')).body.data.appraisal.score).toBeNull();
    await ad.patch(`/api/hr/appraisals/${a._id}`).send({ share: true });
    expect((await tea.get('/api/hr/me')).body.data.appraisal).toMatchObject({ score: 3.6, reviewerNote: 'Well done', status: 'shared' });
    expect((await ad.put('/api/hr/settings').send({ appraisalCriteria: [{ name: 'A', weight: 50 }] })).status).toBe(400);
  });
});
