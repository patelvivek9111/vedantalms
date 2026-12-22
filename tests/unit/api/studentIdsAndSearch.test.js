// Student IDs, course codes and name search: automatic admission numbers and course codes,
// linking student records to logins, and searching courses by title or code.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@studentids.example.com';

let app;
let User;
let Course;
let StudentRecord;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch') };
};

async function makeUser(name, role, extra = {}) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id, ...extra });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${name}${DOMAIN}`, password: PW });
  return { user, token: res.body.token };
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  Course = require('../../../models/course.model');
  StudentRecord = require('../../../models/sis/studentRecord.model');
  await StudentRecord.init();
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([
    User.deleteMany({ email: /@studentids\.example\.com$/i }),
    StudentRecord.deleteMany({}).setOptions({ skipTenantScope: true }),
    Course.deleteMany({ title: /^IDS / }).setOptions({ skipTenantScope: true }),
  ]);
  rootA = await ensureDefaultRootAccount();
  u.admin = await makeUser('admin', 'admin');
  u.teacher = await makeUser('teacher', 'teacher');
  u.student = await makeUser('asha', 'student');
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@studentids\.example\.com$/i });
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

describe('Admission numbers', () => {
  it('gives a new student the next number when none is typed, and keeps a typed one', async () => {
    const a = await as(u.admin.token).post('/api/sis/students').send({ firstName: 'Ravi', admissionNumber: '' });
    expect(a.status).toBe(201);
    expect(a.body.data.admissionNumber).toMatch(/^ADM-\d{4}$/);
    const b = await as(u.admin.token).post('/api/sis/students').send({ firstName: 'Zoya' });
    expect(b.body.data.admissionNumber).not.toBe(a.body.data.admissionNumber);
    const c = await as(u.admin.token).post('/api/sis/students').send({ firstName: 'Meera', admissionNumber: 'S-77' });
    expect(c.body.data.admissionNumber).toBe('S-77');
  });

  it('imports rows without an admission number and numbers them, linking logins by email', async () => {
    const csvText = `first_name,last_name,class,email\nAsha,T,9,asha${DOMAIN}\nKiran,P,9,\n`;
    const dry = await as(u.admin.token).post('/api/sis/students/import').send({ csvText, dryRun: true });
    expect(dry.status).toBe(200);
    expect(dry.body.data.summary.errors).toBe(0);
    expect(dry.body.data.rows[0].admissionNumber).toBe('New number');
    const run = await as(u.admin.token).post('/api/sis/students/import').send({ csvText, dryRun: false });
    expect(run.body.data.results.created).toBe(2);
    expect(run.body.data.results.loginsLinked).toBe(1);
    const asha = await StudentRecord.findOne({ firstName: 'Asha' }).setOptions({ skipTenantScope: true }).lean();
    expect(String(asha.userId)).toBe(String(u.student.user._id));
    // The admission number is copied onto the login, so the student and teachers see the same ID.
    const login = await User.findById(u.student.user._id).lean();
    expect(login.studentProfile.admissionNumber).toBe(asha.admissionNumber);
    const me = await as(u.student.token).get('/api/auth/me');
    expect(me.body.user.admissionNumber).toBe(asha.admissionNumber);
  });
});

describe('Student logins', () => {
  it('creates a login for a record and invites the student', async () => {
    const rec = (await as(u.admin.token).post('/api/sis/students').send({ firstName: 'Neel', admissionNumber: 'S-1' })).body.data;
    const missing = await as(u.admin.token).post(`/api/sis/students/${rec._id}/login`).send({});
    expect(missing.status).toBe(400);
    const res = await as(u.admin.token).post(`/api/sis/students/${rec._id}/login`).send({ email: `neel${DOMAIN}` });
    expect(res.status).toBe(201);
    expect(res.body.data.created).toBe(true);
    expect(res.body.data.inviteUrl).toContain('/accept-invite?token=');
    const user = await User.findOne({ email: `neel${DOMAIN}` }).lean();
    expect(user.role).toBe('student');
    expect(user.studentProfile.admissionNumber).toBe('S-1');
    const detail = await as(u.admin.token).get(`/api/sis/students/${rec._id}`);
    expect(detail.body.data.login.email).toBe(`neel${DOMAIN}`);
    const again = await as(u.admin.token).post(`/api/sis/students/${rec._id}/login`).send({ email: `neel${DOMAIN}` });
    expect(again.status).toBe(409);
  });

  it('links an existing student login, refuses a staff email, and lists records without a login', async () => {
    const rec = (await as(u.admin.token).post('/api/sis/students').send({ firstName: 'Asha', admissionNumber: 'S-2' })).body.data;
    const other = (await as(u.admin.token).post('/api/sis/students').send({ firstName: 'Other', admissionNumber: 'S-3' })).body.data;
    const staff = await as(u.admin.token).post(`/api/sis/students/${other._id}/login`).send({ email: `teacher${DOMAIN}` });
    expect(staff.status).toBe(409);
    const link = await as(u.admin.token).post(`/api/sis/students/${rec._id}/login`).send({ email: `asha${DOMAIN}` });
    expect(link.body.data.created).toBe(false);
    const taken = await as(u.admin.token).patch(`/api/sis/students/${other._id}`).send({ userId: String(u.student.user._id) });
    expect(taken.status).toBe(409);
    const none = await as(u.admin.token).get('/api/sis/students?login=none&status=');
    expect(none.body.data.map((s) => s.admissionNumber)).toEqual(['S-3']);
    // Changing the admission number updates the login's copy.
    await as(u.admin.token).patch(`/api/sis/students/${rec._id}`).send({ admissionNumber: 'S-2B' });
    expect((await User.findById(u.student.user._id).lean()).studentProfile.admissionNumber).toBe('S-2B');
  });

  it('sends the set-password link to an email the student can open', async () => {
    const { sendEmail } = require('../../../utils/emailService');
    sendEmail.mockClear();
    const rec = (await as(u.admin.token).post('/api/sis/students').send({ firstName: 'Neel', admissionNumber: 'S-10' })).body.data;
    const school = `neel.school${DOMAIN}`;
    const res = await as(u.admin.token).post(`/api/sis/students/${rec._id}/login`).send({
      email: school,
      notifyEmail: 'neel.home@example.com',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.notifyEmail).toBe('neel.home@example.com');
    expect(sendEmail).toHaveBeenCalled();
    expect(sendEmail.mock.calls[0][0]).toBe('neel.home@example.com');
    expect(sendEmail.mock.calls[0][2]).toContain(school);
    const user = await User.findOne({ email: school }).lean();
    expect(user.personalEmail).toBe('neel.home@example.com');

    const again = await as(u.admin.token).post(`/api/sis/students/${rec._id}/login/resend`).send({ notifyEmail: 'neel.other@example.com' });
    expect(again.status).toBe(201);
    expect(sendEmail.mock.calls.at(-1)[0]).toBe('neel.other@example.com');
    // Who sent a set-password link, and to which inbox, is on the record.
    const SystemAuditEvent = require('../../../models/systemAuditEvent.model');
    const ev = await SystemAuditEvent.findOne({ entityId: rec._id, action: 'sis.student.password_link_resent' }).lean();
    expect(ev).toBeTruthy();
    expect(ev.before.sentTo).toBe('neel.home@example.com');
    expect(ev.after.sentTo).toBe('neel.other@example.com');
    expect(ev.severity).toBe('warning');
  });

  it('is office-only', async () => {
    const rec = (await as(u.admin.token).post('/api/sis/students').send({ firstName: 'X', admissionNumber: 'S-9' })).body.data;
    const res = await as(u.teacher.token).post(`/api/sis/students/${rec._id}/login`).send({ email: `x${DOMAIN}` });
    expect(res.status).toBe(403);
  });
});

describe('Courses', () => {
  it('gives a course without a code a short unique one from its title', async () => {
    const one = await as(u.teacher.token).post('/api/courses').send({ title: 'IDS Maths 9A', description: 'A course for the ID tests.' });
    expect([200, 201]).toContain(one.status);
    const two = await as(u.teacher.token).post('/api/courses').send({ title: 'IDS Maths 9A', description: 'A course for the ID tests.' });
    const typed = await as(u.teacher.token).post('/api/courses').send({ title: 'IDS Physics', description: 'A course for the ID tests.', catalog: { courseCode: 'PHY-1' } });
    const codes = await Course.find({ title: /^IDS / }).setOptions({ skipTenantScope: true }).sort({ createdAt: 1 }).lean();
    expect(codes.map((c) => c.catalog.courseCode)).toEqual(['IDS9A', 'IDS9A-2', 'PHY-1']);
    expect(two.status).toBe(one.status);
    expect(typed.status).toBe(one.status);
  });

  it('lets office staff search courses by title or code, but not students', async () => {
    await as(u.teacher.token).post('/api/courses').send({ title: 'IDS Chemistry', description: 'A course for the ID tests.', catalog: { courseCode: 'CHEM11' } });
    const byTitle = await as(u.admin.token).get('/api/registrar/courses/search?q=chemis');
    expect(byTitle.status).toBe(200);
    expect(byTitle.body.data[0].catalog.courseCode).toBe('CHEM11');
    expect(byTitle.body.data[0].instructor.firstName).toBe('teacher');
    const byCode = await as(u.admin.token).get('/api/registrar/courses/search?q=chem11');
    expect(byCode.body.data).toHaveLength(1);
    const regex = await as(u.admin.token).get('/api/registrar/courses/search?q=.*');
    expect(regex.body.data).toHaveLength(0);
    const short = await as(u.admin.token).get('/api/registrar/courses/search?q=c');
    expect(short.status).toBe(400);
    const student = await as(u.student.token).get('/api/registrar/courses/search?q=chem');
    expect(student.status).toBe(403);
  });
});
