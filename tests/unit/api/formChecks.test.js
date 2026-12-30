// Wrong values in the admin and Office forms: refused, with the reason in plain words.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const checks = require('../../../utils/fieldChecks');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const DOMAIN = '@formchecks.example.com';
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
let app;
let User;
let root;
let models;
let admin;
let office;

const login = (email) => request(app).post('/api/auth/login').set('Host', 'localhost').send({ email, password: PW });
const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', 'localhost').set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), put: wrap('put'), patch: wrap('patch') };
};
async function staff(name, role) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: root._id, accountId: root._id });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: root._id, role });
  return as((await login(`${name}${DOMAIN}`)).body.token);
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  models = ['classGroup', 'studentRecord', 'guardian', 'admissionCycle', 'bellSchedule', 'leaveRequest', 'exam'].map((m) => require(`../../../models/sis/${m}.model`));
});
const clean = () => Promise.all([User.deleteMany({ email: /@formchecks\.example\.com$/i }), ...models.map((m) => m.deleteMany({}))]);
beforeEach(async () => {
  clearTenantCache();
  await clean();
  root = await ensureDefaultRootAccount();
  admin = await staff('admin', 'admin');
  office = await staff('office', 'registrar');
});
afterEach(clean);
afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

async function refused(call, message) {
  const res = await call;
  expect({ status: res.status, message: res.body.message }).toEqual({ status: 400, message: expect.stringMatching(message) });
  expect(res.body.message).not.toMatch(/validation failed|Path `/);
}

describe('field checks', () => {
  it('accepts what schools write and refuses what is plainly wrong', () => {
    for (const ok of ['', '9876543210', '+91 98765 43210', '079 5550 0100', '(079) 555-0100']) expect(checks.isPhone(ok)).toBe(true);
    for (const bad of ['abc', '12', '98765x43210']) expect(checks.isPhone(bad)).toBe(false);
    for (const ok of ['', '2026-27', '2026-2027', '2099-00', '2026']) expect(checks.isAcademicYear(ok)).toBe(true);
    for (const bad of ['abc', '2026-29', '26-27', '20xx']) expect(checks.isAcademicYear(bad)).toBe(false);
    expect(checks.isPastDate(day(5))).toBe(false);
    expect(checks.isPastDate('1800-01-01')).toBe(false);
    expect(checks.isPastDate('2015-05-01')).toBe(true);
  });
});

describe('admin forms', () => {
  it('checks the user form and explains each problem', async () => {
    const good = { firstName: 'Tara', lastName: 'Rao', email: `tara${DOMAIN}`, password: PW, role: 'teacher' };
    await refused(admin.post('/api/admin/users').send({ ...good, email: 'nope' }), /valid email/);
    await refused(admin.post('/api/admin/users').send({ ...good, firstName: '  ' }), /First name is required/);
    await refused(admin.post('/api/admin/users').send({ ...good, lastName: 'x'.repeat(101) }), /too long/);
    await refused(admin.post('/api/admin/users').send({ ...good, role: 'wizard' }), /Choose a role/);
    expect(await User.countDocuments({ email: good.email })).toBe(0);
  });

  it('stops the old address signing in after an email change', async () => {
    const made = await admin.post('/api/admin/users').send({ firstName: 'Tara', lastName: 'Rao', email: `old${DOMAIN}`, password: PW, role: 'teacher' });
    expect((await login(`old${DOMAIN}`)).status).toBe(200);
    expect((await admin.put(`/api/admin/users/${made.body.data._id}`).send({ email: `new${DOMAIN}` })).status).toBe(200);
    expect((await login(`old${DOMAIN}`)).status).toBe(401);
    expect((await login(`new${DOMAIN}`)).status).toBe(200);
  });

  it('refuses settings that would lock people out', async () => {
    await refused(admin.put('/api/admin/settings').send({ security: { maxLoginAttempts: 0 } }), /login attempts must be a number from 3 to 20/);
    await refused(admin.put('/api/admin/settings').send({ security: { sessionTimeout: -5 } }), /Session timeout/);
    await refused(admin.put('/api/admin/settings').send({ general: { siteName: ' ' } }), /name/);
    await refused(office.patch('/api/academic/settings').send({ institutionMode: 'zz' }), /Choose school, college or mixed/);
  });

  it('lets the admin, and only the admin, sign in during maintenance', async () => {
    try {
      expect((await admin.put('/api/admin/settings').send({ general: { maintenanceMode: true } })).status).toBe(200);
      expect((await login(`admin${DOMAIN}`)).status).toBe(200);
      expect((await login(`office${DOMAIN}`)).status).toBe(503);
      expect((await office.get('/api/sis/exams')).status).toBe(503);
    } finally {
      await admin.put('/api/admin/settings').send({ general: { maintenanceMode: false } });
    }
    expect((await login(`office${DOMAIN}`)).status).toBe(200);
  });

  it('keeps the school type the admin chose, including mixed', async () => {
    const before = (await admin.get('/api/academic/settings')).body.data.institutionMode;
    try {
      await admin.patch('/api/academic/settings').send({ institutionMode: 'school' });
      await admin.patch('/api/academic/settings').send({ institutionMode: 'mixed' });
      expect((await admin.get('/api/academic/settings')).body.data.institutionMode).toBe('mixed');
    } finally {
      await admin.patch('/api/academic/settings').send({ institutionMode: before });
    }
  });
});

describe('Office forms', () => {
  const student = { firstName: 'Riya', lastName: 'Vora', admissionNumber: 'FC-1', dateOfBirth: '2013-01-01', admissionDate: '2020-04-01' };

  it('checks student and guardian details', async () => {
    await refused(office.post('/api/sis/students').send({ ...student, firstName: '' }), /^First name is required$/);
    await refused(office.post('/api/sis/students').send({ ...student, dateOfBirth: day(9), admissionDate: '' }), /Date of birth/);
    await refused(office.post('/api/sis/students').send({ ...student, dateOfBirth: 'rubbish' }), /Date of birth is not a valid date/);
    await refused(office.post('/api/sis/students').send({ ...student, admissionDate: '2010-01-01' }), /after the date of birth/);
    const made = await office.post('/api/sis/students').send(student);
    expect(made.status).toBe(201);
    const id = made.body.data._id;
    await refused(office.post(`/api/sis/students/${id}/guardians`).send({ firstName: 'Mina', phone: 'abc', relationship: 'mother' }), /valid phone number/);
    const leave = { studentId: id, fromDate: day(3), toDate: day(4), reason: 'Wedding' };
    expect((await office.post('/api/sis/attendance/leave').send(leave)).status).toBe(201);
    expect((await office.post('/api/sis/attendance/leave').send(leave)).status).toBe(409);
  });

  it('checks years, dates and bell times', async () => {
    await refused(office.post('/api/sis/classes').send({ academicYear: '20xx', classLevel: '6', section: 'A' }), /2026-27/);
    await refused(office.post('/api/sis/admissions/cycles').send({ name: 'FC', opensAt: day(9), closesAt: day(1) }), /close after they open/);
    const period = (index, start, end, days) => ({ index, label: String(index + 1), start, end, ...(days ? { days } : {}) });
    const bell = (periods) => office.post('/api/sis/bell-schedules').send({ name: 'Day', days: [1, 2, 3], periods });
    await refused(bell([period(0, '08:00', '09:00'), period(1, '08:30', '10:00')]), /overlap/);
    expect((await bell([period(0, '08:00', '09:00', [1]), period(1, '08:30', '10:00', [2]), period(2, '10:00', '11:00')])).status).toBe(201);
    await refused(office.post('/api/sis/bell-schedules').send({ name: 'None', days: [], periods: [] }), /at least one school day/);
    await refused(
      office.post('/api/sis/exams').send({ name: 'Annual', academicYear: '2026-27', classLevels: ['6'], components: [{ key: 't', label: 'Theory', maxMarks: 80 }], papers: [{ classLevel: '6', subject: 'Maths', date: day(5), start: '12:00', end: '09:00' }] }),
      /Maths paper must end after it starts/
    );
  });
});
