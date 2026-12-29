// Certificates: bonafide, TC (dues check, one original, duplicate, status change), character, migration, QR verification.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@siscert.example.com';

let app;
let User;
let models;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post') };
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
  for (const m of ['studentRecord', 'guardian', 'guardianLink', 'certificate', 'feeDemand', 'promotionRecord', 'schoolProfile', 'sisCounter']) models[m] = require(`../../../models/sis/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@siscert\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.teacher = await makeUser('teacher', 'teacher');
});

// Leave no staff behind: other suites list every teacher in the school.
afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@siscert\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });

async function student(over = {}) {
  const s = await models.studentRecord.create({ ...t(), admissionNumber: 'S-1', firstName: 'Asha', lastName: 'Rao', gender: 'female', dateOfBirth: new Date('2012-06-01'), classLevel: '9', section: 'A', admissionDate: new Date('2018-04-02'), govt: { boardSubjects: [{ code: '041', name: 'Mathematics' }] }, ...over });
  const m = await models.guardian.create({ ...t(), firstName: 'Meena' });
  await models.guardianLink.create({ ...t(), studentId: s._id, guardianId: m._id, relationship: 'mother' });
  return s;
}

describe('Certificates', () => {
  it('issues a bonafide with a number, a frozen copy and a QR check anyone can open', async () => {
    const s = await student();
    await models.schoolProfile.create({ ...t(), name: 'Sunrise School', udiseCode: '29200100101' });
    const o = as(u.office.token);
    expect((await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'bonafide' })).status).toBe(400);
    expect((await as(u.teacher.token).post(`/api/sis/students/${s._id}/certificates`).send({ type: 'bonafide', purpose: 'Bank' })).status).toBe(403);
    const r = await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'bonafide', purpose: 'Opening a bank account' });
    expect(r.status).toBe(201);
    const c = r.body.data;
    expect(c.number).toMatch(/^BON\/\d{4}\/0001$/);
    expect(c.data).toMatchObject({ name: 'Asha Rao', mother: 'Meena', dateOfBirth: '01/06/2012', dateOfBirthWords: 'First June Two Thousand Twelve', classWords: 'Ninth', purpose: 'Opening a bank account' });
    expect(c.verifyUrl).toMatch(new RegExp(`/verify/${c.verifyCode}$`));
    expect(c.school.name).toBe('Sunrise School');

    // A later change to the student record does not change what was printed.
    await models.studentRecord.updateOne({ _id: s._id }, { $set: { firstName: 'Changed' } });
    expect((await o.get(`/api/sis/certificates/${c._id}`)).body.data.data.name).toBe('Asha Rao');
    expect((await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'bonafide', purpose: 'Passport' })).body.data.number).toMatch(/\/0002$/);

    const v = await request(app).get(`/api/public/certificates/verify/${c.verifyCode}`);
    expect(v.status).toBe(200);
    expect(v.body.data).toMatchObject({ valid: true, type: 'bonafide', number: c.number, student: { name: 'Asha Rao', classLevel: '9' }, school: { name: 'Sunrise School' } });
    expect(v.body.data.student.mother).toBeUndefined();
    expect((await request(app).get('/api/public/certificates/verify/doesnotexist1')).status).toBe(404);
  });

  it('holds a TC for unpaid fees unless the admin gives a reason, and takes the student off the roll', async () => {
    const s = await student();
    await models.feeDemand.create({ ...t(), studentId: s._id, academicYear: '2026-27', label: 'Term 2', dueDate: new Date('2027-01-10'), lines: [{ feeHeadId: new mongoose.Types.ObjectId(), name: 'Tuition', amount: 500000, total: 500000 }], total: 500000 });
    await models.promotionRecord.create({ ...t(), academicYear: '2025-26', studentId: s._id, fromClass: '8', fromSection: 'A', toClass: '9', toSection: 'A', result: 'promoted', decidedBy: u.office.user._id });
    const body = { type: 'tc', reason: 'Family moving to Pune', conduct: 'Very good', leavingDate: '2027-02-15' };
    const o = as(u.office.token);
    const held = await o.post(`/api/sis/students/${s._id}/certificates`).send(body);
    expect(held.body.code).toBe('DUES_PENDING');
    expect(held.body.message).toContain('₹5,000');
    expect((await as(u.admin.token).post(`/api/sis/students/${s._id}/certificates`).send(body)).body.code).toBe('DUES_PENDING');
    const tc = (await as(u.admin.token).post(`/api/sis/students/${s._id}/certificates`).send({ ...body, overrideReason: 'State rule: TC cannot be withheld for fees' })).body.data;
    expect(tc.number).toMatch(/^TC\//);
    expect(tc.data).toMatchObject({ duesCleared: false, leavingDate: '15/02/2027', qualifiedForPromotion: 'Yes, to class 9', subjects: ['041 Mathematics'], conduct: 'Very good' });
    expect((await models.studentRecord.findById(s._id).lean()).status).toBe('transferred');

    // Only one original; a duplicate is the admin's and points at it.
    expect((await o.post(`/api/sis/students/${s._id}/certificates`).send(body)).body.code).toBe('TC_EXISTS');
    expect((await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'tc', duplicate: true, reason: 'Lost' })).status).toBe(403);
    const dup = (await as(u.admin.token).post(`/api/sis/students/${s._id}/certificates`).send({ type: 'tc', duplicate: true, reason: 'Lost' })).body.data;
    expect(dup.duplicateOf).toBe(tc._id);
    expect(dup.data.issuedOriginallyAs).toBe(tc.number);

    // Cancelling the original (admin only) cancels the copy and puts the student back.
    expect((await o.post(`/api/sis/certificates/${tc._id}/cancel`).send({ reason: 'x' })).status).toBe(403);
    expect((await as(u.admin.token).post(`/api/sis/certificates/${tc._id}/cancel`).send({ reason: 'Family stayed' })).status).toBe(200);
    expect((await models.studentRecord.findById(s._id).lean()).status).toBe('enrolled');
    const v = (await request(app).get(`/api/public/certificates/verify/${dup.verifyCode}`)).body.data;
    expect(v).toMatchObject({ valid: false, status: 'cancelled', duplicate: true });
  });

  it('keeps a student who passed out as alumni when the TC is collected later', async () => {
    const s = await student();
    await models.studentRecord.updateOne({ _id: s._id }, { $set: { status: 'alumni', leftDate: new Date('2026-03-31') } });
    const res = await as(u.office.token)
      .post(`/api/sis/students/${s._id}/certificates`)
      .send({ type: 'tc', reason: 'Completed class 12', conduct: 'Good', leavingDate: '2026-03-31', studentStatus: 'transferred' });
    expect(res.status).toBe(201);
    const after = await models.studentRecord.findById(s._id).lean();
    expect(after.status).toBe('alumni');
    expect(after.leftDate.toISOString().slice(0, 10)).toBe('2026-03-31');
  });

  it('issues character and migration certificates with their own checks', async () => {
    const s = await student({ status: 'alumni', ids: { boardRegistrationNumber: 'B1234' } });
    const o = as(u.office.token);
    expect((await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'bonafide', purpose: 'x' })).body.code).toBe('NOT_ENROLLED');
    const ch = (await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'character', period: '2018 to 2027' })).body.data;
    expect(ch.data).toMatchObject({ conduct: 'Good', period: '2018 to 2027' });
    expect((await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'migration' })).status).toBe(400);
    const mig = (await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'migration', yearOfPassing: '2027', result: 'Pass', board: 'CBSE' })).body.data;
    expect(mig.data).toMatchObject({ boardRollNumber: 'B1234', yearOfPassing: '2027' });
    expect((await o.get(`/api/sis/certificates?studentId=${s._id}`)).body.data.map((c) => c.type).sort()).toEqual(['character', 'migration']);
    expect((await o.post(`/api/sis/students/${s._id}/certificates`).send({ type: 'degree' })).status).toBe(400);
  });

  it('never issues for or shows another school’s students', async () => {
    const other = new mongoose.Types.ObjectId();
    const foreign = await models.studentRecord.create({ rootAccountId: other, accountId: other, admissionNumber: 'X', firstName: 'Foreign', classLevel: '9', section: 'A' });
    const fc = await models.certificate.create({ rootAccountId: other, accountId: other, type: 'bonafide', number: 'BON/2627/0001', studentId: foreign._id, verifyCode: 'foreigncode1', issuedBy: u.office.user._id, data: { name: 'Foreign' } });
    const o = as(u.office.token);
    expect((await o.post(`/api/sis/students/${foreign._id}/certificates`).send({ type: 'bonafide', purpose: 'x' })).status).toBe(404);
    expect((await o.get(`/api/sis/certificates/${fc._id}`)).status).toBe(404);
    expect((await o.get('/api/sis/certificates')).body.data).toHaveLength(0);
    expect((await as(u.admin.token).post(`/api/sis/certificates/${fc._id}/cancel`).send({ reason: 'x' })).status).toBe(404);
  });
});
