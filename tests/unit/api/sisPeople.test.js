// SIS people records: students, guardians, guardian links and consent.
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
const DOMAIN = '@sispeople.example.com';

describe('SIS people API', () => {
  let app;
  let User;
  let StudentRecord;
  let Guardian;
  let GuardianLink;
  let ConsentRecord;
  let SystemAuditEvent;
  let rootA;
  const tokens = {};

  const login = (email) => request(app).post('/api/auth/login').set('Host', HOST).send({ email, password: PW });
  const as = (token) => {
    const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
    return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), delete: wrap('delete') };
  };

  async function makeUser(name, role, extra = {}) {
    const user = await User.create({
      firstName: name, lastName: 'Sis', email: `${name}${DOMAIN}`, password: PW,
      role, rootAccountId: rootA._id, accountId: rootA._id, ...extra,
    });
    const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
    const memberRole = ['admin', 'registrar'].includes(role) ? role : role === 'teacher' ? 'teacher' : 'student';
    await ensureAccountMembership({ user, rootAccountId: rootA._id, role: memberRole });
    const res = await login(`${name}${DOMAIN}`);
    expect(res.body.token).toBeTruthy();
    return { user, token: res.body.token };
  }

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    StudentRecord = require('../../../models/sis/studentRecord.model');
    Guardian = require('../../../models/sis/guardian.model');
    GuardianLink = require('../../../models/sis/guardianLink.model');
    ConsentRecord = require('../../../models/sis/consentRecord.model');
    SystemAuditEvent = require('../../../models/systemAuditEvent.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await Promise.all([
      User.deleteMany({ email: new RegExp(`${DOMAIN.replace('.', '\\.')}$`, 'i') }),
      StudentRecord.deleteMany({}),
      Guardian.deleteMany({}),
      GuardianLink.deleteMany({}),
      ConsentRecord.collection.deleteMany({}),
    ]);
    rootA = await ensureDefaultRootAccount();
    tokens.admin = (await makeUser('admin', 'admin')).token;
    tokens.office = (await makeUser('office', 'registrar')).token;
  });

  afterAll(async () => {
    clearTenantCache();
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });

  const newStudent = (extra = {}) => ({
    admissionNumber: 'ADM-001', firstName: 'Asha', lastName: 'Rao', classLevel: '8', section: 'A', ...extra,
  });

  it('lets Office staff create, read, list and edit a student, and audits each write', async () => {
    const created = await as(tokens.office).post('/api/sis/students').send(newStudent({
      medical: { allergies: 'Peanuts' }, ids: { apaarId: '123456789012' },
    }));
    expect(created.status).toBe(201);
    const id = created.body.data._id;
    expect(created.body.data.rootAccountId).toBe(String(rootA._id));

    const list = await as(tokens.office).get('/api/sis/students?classLevel=8');
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].medical).toBeUndefined();

    const one = await as(tokens.admin).get(`/api/sis/students/${id}`);
    expect(one.status).toBe(200);
    expect(one.body.data.student.medical.allergies).toBe('Peanuts');

    const edit = await as(tokens.office).patch(`/api/sis/students/${id}`).send({ section: 'B', ids: { pen: '998877' } });
    expect(edit.status).toBe(200);
    expect(edit.body.data.section).toBe('B');
    expect(edit.body.data.ids.apaarId).toBe('123456789012');
    expect(edit.body.data.ids.pen).toBe('998877');

    const events = await SystemAuditEvent.find({ entityType: 'sis.student', entityId: id }).lean();
    expect(events.map((e) => e.action).sort()).toEqual(['sis.student.created', 'sis.student.updated']);
    expect(events.find((e) => e.action === 'sis.student.created').after.medical).toBe('[restricted]');
  });

  it('keeps only the last four Aadhaar digits', async () => {
    const res = await as(tokens.office).post('/api/sis/students').send(newStudent({ ids: { aadhaar: '1234 5678 9012' } }));
    expect(res.status).toBe(201);
    const stored = await StudentRecord.findById(res.body.data._id).lean();
    expect(stored.ids.aadhaarLast4).toBe('9012');
    expect(JSON.stringify(stored)).not.toContain('12345678');
  });

  it('rejects a duplicate admission number and a bad APAAR ID', async () => {
    expect((await as(tokens.office).post('/api/sis/students').send(newStudent())).status).toBe(201);
    const dup = await as(tokens.office).post('/api/sis/students').send(newStudent({ firstName: 'Other' }));
    expect(dup.status).toBe(409);
    const bad = await as(tokens.office).post('/api/sis/students').send(newStudent({ admissionNumber: 'ADM-2', ids: { apaarId: '12' } }));
    expect(bad.status).toBe(400);
  });

  it('refuses teachers, students and branch-limited office staff', async () => {
    const teacher = await makeUser('teacher', 'teacher');
    const student = await makeUser('student', 'student');
    const branch = await makeUser('branch', 'registrar', { branchAccountId: rootA._id });
    for (const t of [teacher.token, student.token, branch.token]) {
      expect((await as(t).get('/api/sis/students')).status).toBe(403);
      expect((await as(t).post('/api/sis/students').send(newStudent())).status).toBe(403);
    }
  });

  it('never shows or changes another school’s students', async () => {
    const otherRoot = new mongoose.Types.ObjectId();
    const foreign = await StudentRecord.create({
      admissionNumber: 'X-1', firstName: 'Foreign', rootAccountId: otherRoot, accountId: otherRoot,
    });
    const list = await as(tokens.admin).get('/api/sis/students');
    expect(list.body.data.find((s) => s._id === String(foreign._id))).toBeUndefined();
    expect((await as(tokens.admin).get(`/api/sis/students/${foreign._id}`)).status).toBe(404);
    expect((await as(tokens.admin).patch(`/api/sis/students/${foreign._id}`).send({ firstName: 'Hacked' })).status).toBe(404);
    expect((await as(tokens.admin).post(`/api/sis/students/${foreign._id}/guardians`).send({ firstName: 'G', relationship: 'mother' })).status).toBe(404);
    expect((await StudentRecord.findById(foreign._id).lean()).firstName).toBe('Foreign');

    const foreignGuardian = await Guardian.create({ firstName: 'FG', rootAccountId: otherRoot, accountId: otherRoot });
    const mine = (await as(tokens.office).post('/api/sis/students').send(newStudent())).body.data;
    const link = await as(tokens.office).post(`/api/sis/students/${mine._id}/guardians`).send({ guardianId: foreignGuardian._id, relationship: 'mother' });
    expect(link.status).toBe(404);
  });

  it('adds guardians, keeps one primary, edits and removes links', async () => {
    const s = (await as(tokens.office).post('/api/sis/students').send(newStudent())).body.data;
    const mother = await as(tokens.office).post(`/api/sis/students/${s._id}/guardians`).send({
      guardian: { firstName: 'Meera', phone: '9876543210' }, link: { relationship: 'mother', isPrimary: true },
    });
    expect(mother.status).toBe(201);
    const father = await as(tokens.office).post(`/api/sis/students/${s._id}/guardians`).send({
      firstName: 'Ravi', relationship: 'father', isPrimary: true,
    });
    expect(father.status).toBe(201);

    const again = await as(tokens.office).post(`/api/sis/students/${s._id}/guardians`).send({ guardianId: father.body.data.guardian._id, relationship: 'father' });
    expect(again.status).toBe(409);

    const detail = (await as(tokens.office).get(`/api/sis/students/${s._id}`)).body.data;
    expect(detail.guardians).toHaveLength(2);
    expect(detail.guardians.filter((g) => g.link.isPrimary)).toHaveLength(1);
    expect(detail.guardians.find((g) => g.link.isPrimary).guardian.firstName).toBe('Ravi');

    const custody = await as(tokens.office).patch(`/api/sis/guardian-links/${father.body.data.link._id}`).send({ canPickUp: false, custodyNote: 'Court order on file' });
    expect(custody.status).toBe(200);
    const ev = await SystemAuditEvent.findOne({ action: 'sis.guardian_link.updated' }).lean();
    expect(ev.severity).toBe('warning');

    const g = await as(tokens.office).patch(`/api/sis/guardians/${mother.body.data.guardian._id}`).send({ phone: '9000000000' });
    expect(g.body.data.phone).toBe('9000000000');

    expect((await as(tokens.office).delete(`/api/sis/guardian-links/${father.body.data.link._id}`)).status).toBe(200);
    expect(await GuardianLink.countDocuments({ studentId: s._id })).toBe(1);
  });

  it('only links a guardian login that is a Parent account in this school', async () => {
    const s = (await as(tokens.office).post('/api/sis/students').send(newStudent())).body.data;
    const teacher = await makeUser('teach2', 'teacher');
    const res = await as(tokens.office).post(`/api/sis/students/${s._id}/guardians`).send({ firstName: 'X', userId: teacher.user._id, relationship: 'father' });
    expect(res.status).toBe(400);
  });

  it('records consent as an append-only history and tracks the current decision', async () => {
    const s = (await as(tokens.office).post('/api/sis/students').send(newStudent())).body.data;
    const m = (await as(tokens.office).post(`/api/sis/students/${s._id}/guardians`).send({ firstName: 'Meera', relationship: 'mother' })).body.data;
    const c1 = await as(tokens.office).post(`/api/sis/students/${s._id}/consents`).send({ purpose: 'photo_publication', decision: 'granted', guardianId: m.guardian._id, decidedAt: '2026-06-01' });
    expect(c1.status).toBe(201);
    const c2 = await as(tokens.office).post(`/api/sis/students/${s._id}/consents`).send({ purpose: 'photo_publication', decision: 'withdrawn', guardianId: m.guardian._id, decidedAt: '2026-09-01' });
    expect(c2.status).toBe(201);
    await as(tokens.office).post(`/api/sis/students/${s._id}/consents`).send({ purpose: 'apaar_id', decision: 'refused' });

    const detail = (await as(tokens.office).get(`/api/sis/students/${s._id}`)).body.data;
    expect(detail.consents).toHaveLength(3);
    expect(detail.currentConsent).toEqual({ photo_publication: 'withdrawn', apaar_id: 'refused' });
    expect(detail.student.ids.apaarStatus).toBe('refused');

    await expect(ConsentRecord.deleteOne({ _id: c1.body.data._id })).rejects.toThrow(/cannot be changed/);
    const unlinked = await as(tokens.office).post(`/api/sis/students/${s._id}/consents`).send({ purpose: 'other', decision: 'granted', guardianId: new mongoose.Types.ObjectId() });
    expect(unlinked.status).toBe(400);
    const badPurpose = await as(tokens.office).post(`/api/sis/students/${s._id}/consents`).send({ purpose: 'nope', decision: 'granted' });
    expect(badPurpose.status).toBe(400);
  });
});
