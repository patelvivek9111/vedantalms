// School overview dashboard and custom student reports: who sees what, numbers, filters, CSV and saved reports.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@sisinsights.example.com';

let app;
let User;
let models;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), delete: wrap('delete') };
};

async function makeUser(name, role) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${name}${DOMAIN}`, password: PW });
  return { user, token: res.body.token };
}

const MODELS = ['studentRecord', 'guardian', 'guardianLink', 'classGroup', 'dailyAttendance', 'feeDemand', 'feePayment', 'incident', 'savedReport', 'transportRoute', 'transportAllocation', 'libraryLoan'];

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  models = {};
  for (const m of MODELS) models[m] = require(`../../../models/sis/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@sisinsights\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.accountant = await makeUser('accounts', 'accountant');
  u.teacher = await makeUser('teacher', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisinsights\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });
const today = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
const DAY = 86400000;

async function school() {
  const a = await models.studentRecord.create({ ...t(), admissionNumber: 'S-1', firstName: 'Asha', lastName: 'Rao', classLevel: '9', section: 'A', rollNumber: '1', gender: 'female', socialCategory: 'obc' });
  const b = await models.studentRecord.create({ ...t(), admissionNumber: 'S-2', firstName: 'Ravi', lastName: 'Kumar', classLevel: '9', section: 'A', rollNumber: '2', gender: 'male' });
  const c = await models.studentRecord.create({ ...t(), admissionNumber: 'S-3', firstName: 'Zoya', classLevel: '10', section: 'A', gender: 'female' });
  await models.studentRecord.create({ ...t(), admissionNumber: 'S-4', firstName: 'Left', classLevel: '10', status: 'withdrawn', leftDate: new Date() });
  const g = await models.guardian.create({ ...t(), firstName: 'Meena', lastName: 'Rao' });
  // Written straight to the database, as an old record: the form no longer accepts such a number.
  await models.guardian.collection.updateOne({ _id: g._id }, { $set: { phone: '=9811111111' } });
  await models.guardianLink.create({ ...t(), studentId: a._id, guardianId: g._id, relationship: 'mother', isPrimary: true });
  const nine = await models.classGroup.create({ ...t(), academicYear: '2026-27', classLevel: '9', section: 'A' });
  await models.classGroup.create({ ...t(), academicYear: '2026-27', classLevel: '10', section: 'A' });
  // Asha: present 1 of 2 days; Ravi present both.
  for (const [i, aStatus] of [[0, 'absent'], [1, 'present']]) {
    await models.dailyAttendance.create({ ...t(), classGroupId: nine._id, academicYear: '2026-27', date: new Date(today().getTime() - i * DAY), markedBy: u.office.user._id, entries: [{ studentId: a._id, status: aStatus }, { studentId: b._id, status: 'present' }] });
  }
  const d = await models.feeDemand.create({ ...t(), studentId: a._id, academicYear: '2026-27', label: 'Term 1', dueDate: new Date(Date.now() - 10 * DAY), total: 1500000, paid: 500000, status: 'partial' });
  await models.feeDemand.create({ ...t(), studentId: b._id, academicYear: '2026-27', label: 'Term 1', dueDate: new Date(Date.now() + 10 * DAY), total: 1000000, status: 'open' });
  await models.feePayment.create({ ...t(), receiptNumber: 'R-1', studentId: a._id, paidOn: new Date(), mode: 'upi', amount: 500000, allocations: [{ demandId: d._id, amount: 500000 }] });
  await models.incident.create({ ...t(), kind: 'concern', studentIds: [a._id], date: new Date(), category: 'late', severity: 'serious', description: 'x', reportedBy: u.office.user._id, status: 'open' });
  await models.incident.create({ ...t(), kind: 'concern', studentIds: [a._id], date: new Date(), category: 'late', severity: 'major', description: 'Not for the Office', reportedBy: u.office.user._id, status: 'open' });
  return { a, b, c };
}

describe('Overview dashboard', () => {
  it('gives the admin the whole school and keeps teachers and parents out', async () => {
    await school();
    expect((await as(u.teacher.token).get('/api/sis/insights/overview')).status).toBe(403);
    expect((await as(u.parent.token).get('/api/sis/insights/overview')).status).toBe(403);
    const res = await as(u.admin.token).get('/api/sis/insights/overview');
    expect(res.status).toBe(200);
    const o = res.body.data;
    expect(o.students.enrolled).toBe(3);
    expect(o.students.leftThisYear).toBe(1);
    expect(o.students.byClass).toEqual([{ classLevel: '9', count: 2 }, { classLevel: '10', count: 1 }]);
    expect(o.attendance.today).toMatchObject({ classesMarked: 1, classesTotal: 2, notMarked: ['10-A'], present: 1, absent: 1, percent: 50 });
    expect(o.attendance.trend).toHaveLength(14);
    expect(o.money).toMatchObject({ collectedToday: 500000, receiptsToday: 1, outstanding: 2000000, overdue: 1000000, overdueStudents: 1 });
    expect(o.welfare).toMatchObject({ seriousOpen: 1 });
  });

  it('shows the accountant money only', async () => {
    await school();
    const o = (await as(u.accountant.token).get('/api/sis/insights/overview')).body.data;
    expect(o.money.outstanding).toBe(2000000);
    expect(o.students).toBeUndefined();
    expect(o.attendance).toBeUndefined();
    expect(o.welfare).toBeUndefined();
  });
});

describe('Custom reports', () => {
  it('builds a report with guardian, fee and attendance columns, filters and sorts it', async () => {
    await school();
    const off = as(u.office.token);
    const res = await off.post('/api/sis/insights/report').send({ columns: ['admissionNumber', 'name', 'guardianPhone', 'feeOverdue', 'attendancePercent'], filters: { classLevel: '9' }, sort: '-attendancePercent' });
    expect(res.status).toBe(200);
    expect(res.body.data.rows).toEqual([
      { admissionNumber: 'S-2', name: 'Ravi Kumar', guardianPhone: '', feeOverdue: 0, attendancePercent: 100 },
      { admissionNumber: 'S-1', name: 'Asha Rao', guardianPhone: '=9811111111', feeOverdue: 10000, attendancePercent: 50 },
    ]);
    const low = await off.post('/api/sis/insights/report').send({ columns: ['name'], filters: { attendanceBelow: 75 } });
    expect(low.body.data.rows).toEqual([{ name: 'Asha Rao' }]);
    const owing = await off.post('/api/sis/insights/report').send({ columns: ['name', 'openConcerns'], filters: { feeOverdueOnly: true } });
    expect(owing.body.data.rows).toEqual([{ name: 'Asha Rao', openConcerns: 1 }]);
    expect((await off.post('/api/sis/insights/report').send({ columns: [] })).status).toBe(400);
    expect((await off.post('/api/sis/insights/report').send({ columns: ['password'] })).status).toBe(403);
  });

  it('keeps the accountant to fee-chasing columns and audits CSV exports with formula cells made safe', async () => {
    await school();
    const acc = as(u.accountant.token);
    const fields = (await acc.get('/api/sis/insights/report-fields')).body.data.columns.map((c) => c.key);
    expect(fields).toContain('feeDue');
    expect(fields).not.toContain('attendancePercent');
    expect(fields).not.toContain('socialCategory');
    expect((await acc.post('/api/sis/insights/report').send({ columns: ['name', 'socialCategory'] })).status).toBe(403);
    expect((await acc.post('/api/sis/insights/report').send({ columns: ['name'], filters: { gender: 'female' } })).status).toBe(403);
    const csv = await acc.post('/api/sis/insights/report.csv').send({ columns: ['name', 'guardianPhone', 'feeDue'], filters: { feeOverdueOnly: true } });
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain("Asha Rao,'=9811111111,10000");
    const Audit = require('../../../models/systemAuditEvent.model');
    expect(await Audit.countDocuments({ action: 'sis.report.exported', actor: u.accountant.user._id }).setOptions({ skipTenantScope: true })).toBe(1);
  });

  it('saves reports, shares them, and only the owner or admin changes them', async () => {
    const off = as(u.office.token);
    const mine = await off.post('/api/sis/insights/reports').send({ name: 'Fee chase 9', columns: ['name', 'feeOverdue'], filters: { classLevel: '9', feeOverdueOnly: true } });
    expect(mine.status).toBe(201);
    const priv = await off.post('/api/sis/insights/reports').send({ name: 'Private', columns: ['name'] });
    expect((await as(u.accountant.token).get('/api/sis/insights/reports')).body.data).toHaveLength(0);
    await off.patch(`/api/sis/insights/reports/${mine.body.data._id}`).send({ name: 'Fee chase 9', columns: ['name', 'feeOverdue'], filters: { classLevel: '9' }, shared: true });
    const seen = (await as(u.accountant.token).get('/api/sis/insights/reports')).body.data;
    expect(seen.map((r) => r.name)).toEqual(['Fee chase 9']);
    expect((await as(u.accountant.token).delete(`/api/sis/insights/reports/${mine.body.data._id}`)).status).toBe(403);
    expect((await as(u.admin.token).delete(`/api/sis/insights/reports/${priv.body.data._id}`)).status).toBe(200);
    expect((await off.post('/api/sis/insights/reports').send({ name: '', columns: ['name'] })).status).toBe(400);
  });
});
