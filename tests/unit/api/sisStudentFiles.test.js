// Student papers and photo (who may see them), change history and siblings.
const fs = require('fs');
const path = require('path');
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
const DOMAIN = '@sisfiles.example.com';
const UPLOADS = path.join(__dirname, '../../../uploads');

let app;
let User;
let models;
let rootA;
let filesBefore;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') };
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
  for (const m of ['studentRecord', 'guardian', 'guardianLink', 'studentDocument', 'classGroup', 'classSubject']) {
    models[m] = require(`../../../models/sis/${m}.model`);
  }
  await Promise.all(Object.values(models).map((m) => m.init()));
  if (!fs.existsSync(UPLOADS)) fs.mkdirSync(UPLOADS);
  filesBefore = new Set(fs.readdirSync(UPLOADS));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@sisfiles\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}))]);
  rootA = await ensureDefaultRootAccount();
  u.admin = await makeUser('admin', 'admin');
  u.other = await makeUser('otherteacher', 'teacher');
  u.student = await makeUser('kid', 'student');
  u.office = await makeUser('office', 'registrar');
  u.teacher = await makeUser('teacher', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisfiles\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  for (const f of fs.readdirSync(UPLOADS)) if (!filesBefore.has(f)) fs.rmSync(path.join(UPLOADS, f), { recursive: true, force: true });
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5c90000000049454e44ae426082', 'hex');

async function setup() {
  const t = { rootAccountId: rootA._id, accountId: rootA._id };
  const asha = await models.studentRecord.create({ ...t, admissionNumber: 'S-1', firstName: 'Asha', classLevel: '4', section: 'a', userId: u.student.user._id });
  const ravi = await models.studentRecord.create({ ...t, admissionNumber: 'S-2', firstName: 'Ravi', classLevel: '2', section: 'B' });
  const mom = await models.guardian.create({ ...t, firstName: 'Mom', email: `mom${DOMAIN}`, userId: u.parent.user._id });
  await models.guardianLink.create({ ...t, studentId: asha._id, guardianId: mom._id, relationship: 'mother' });
  await models.guardianLink.create({ ...t, studentId: ravi._id, guardianId: mom._id, relationship: 'mother' });
  await models.classGroup.create({ ...t, academicYear: '2026-27', classLevel: '4', section: 'A', classTeacherId: u.teacher.user._id, active: true });
  return { asha, ravi };
}

describe('Student papers and photo', () => {
  it('keeps scans to the Office and shows the photo to the right people only', async () => {
    const { asha, ravi } = await setup();
    const off = as(u.office.token);
    const up = await off.post(`/api/sis/students/${asha._id}/photo`).attach('photo', PNG, { filename: 'asha.png', contentType: 'image/png' });
    expect(up.status).toBe(200);
    expect(up.body.data.photoFileId).toBeTruthy();
    expect((await off.post(`/api/sis/students/${asha._id}/photo`).attach('photo', Buffer.from('%PDF-1.4\n%%EOF\n'), { filename: 'x.pdf', contentType: 'application/pdf' })).status).toBe(400);

    for (const [who, code] of [['office', 200], ['admin', 200], ['teacher', 200], ['student', 200], ['other', 404]]) {
      const res = await as(u[who].token).get(`/api/sis/students/${asha._id}/photo`);
      expect([who, res.status]).toEqual([who, code]);
    }
    expect((await as(u.parent.token).get(`/api/parent/children/${asha._id}/photo`)).status).toBe(200);
    expect((await as(u.parent.token).get(`/api/sis/students/${asha._id}/photo`)).status).toBe(403);
    expect((await as(u.office.token).get(`/api/sis/students/${ravi._id}/photo`)).status).toBe(404);
    // The generic file route does not hand the photo to a teacher.
    const fileId = up.body.data.photoFileId;
    expect((await as(u.teacher.token).get(`/api/files/${fileId}/download`)).status).toBe(403);

    const doc = await off.post(`/api/sis/students/${asha._id}/documents`).field('type', 'Birth certificate').field('status', 'received').attach('file', Buffer.from('%PDF-1.4\n%test\n%%EOF\n'), { filename: 'bc.pdf', contentType: 'application/pdf' });
    expect(doc.status).toBe(201);
    expect(doc.body.data).toMatchObject({ type: 'Birth certificate', status: 'received', fileName: 'bc.pdf' });
    expect((await off.post(`/api/sis/students/${asha._id}/documents`).send({ type: 'Aadhaar card', status: 'pending' })).status).toBe(201);
    expect((await off.post(`/api/sis/students/${asha._id}/documents`).send({ type: 'Passport' })).status).toBe(400);
    const list = await off.get(`/api/sis/students/${asha._id}/documents`);
    expect(list.body.data.documents).toHaveLength(2);
    expect((await as(u.teacher.token).get(`/api/sis/students/${asha._id}/documents`)).status).toBe(403);
    expect((await as(u.teacher.token).get(`/api/sis/student-documents/${doc.body.data._id}/file`)).status).toBe(403);
    const scan = await off.get(`/api/sis/student-documents/${doc.body.data._id}/file`);
    expect(scan.status).toBe(200);
    expect((await off.patch(`/api/sis/student-documents/${doc.body.data._id}`).send({ status: 'verified' })).body.data.status).toBe('verified');
    expect((await as(u.admin.token).delete(`/api/sis/student-documents/${doc.body.data._id}`)).body.data.removed).toBe(true);
    expect((await off.get(`/api/sis/students/${asha._id}/documents`)).body.data.documents).toHaveLength(1);
  });

  it('shows what changed and who changed it, and the brothers and sisters', async () => {
    const { asha, ravi } = await setup();
    const off = as(u.office.token);
    expect((await off.patch(`/api/sis/students/${asha._id}`).send({ section: 'B', rollNumber: '12' })).status).toBe(200);
    await off.post(`/api/sis/students/${asha._id}/documents`).send({ type: 'Transfer certificate', status: 'verified' });
    const h = await off.get(`/api/sis/students/${asha._id}/history`);
    expect(h.status).toBe(200);
    const changed = h.body.data.find((e) => e.action === 'sis.student.updated');
    expect(changed.by).toBe('office T');
    expect(changed.changes).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'Section', to: 'B' }), expect.objectContaining({ field: 'Roll number', to: '12' })]));
    expect(h.body.data[0].action).toBe('sis.student.document_saved');

    // Saving again without a change leaves no line; a parent's entry says who and what.
    await off.patch(`/api/sis/students/${asha._id}`).send({ section: 'B', address: { city: 'Pune' } });
    await off.patch(`/api/sis/students/${asha._id}`).send({ section: 'B' });
    const link = await models.guardianLink.findOne({ studentId: asha._id });
    expect((await off.patch(`/api/sis/guardian-links/${link._id}`).send({ canPickUp: false })).status).toBe(200);
    const later = (await off.get(`/api/sis/students/${asha._id}/history`)).body.data;
    expect(later[0]).toMatchObject({ detail: 'Mom (mother)', changes: [{ field: 'Can pick up', from: 'Yes', to: 'No' }] });
    expect(later[1].changes).toEqual([{ field: 'City or village', from: '', to: 'Pune' }]);
    expect(later).toHaveLength(h.body.data.length + 2);
    expect((await as(u.teacher.token).get(`/api/sis/students/${asha._id}/history`)).status).toBe(403);

    const sib = await off.get(`/api/sis/students/${asha._id}/siblings`);
    expect(sib.body.data).toEqual([expect.objectContaining({ student: expect.objectContaining({ admissionNumber: 'S-2' }), through: ['Mom'] })]);
    expect((await off.get(`/api/sis/students/${ravi._id}/siblings`)).body.data[0].student.admissionNumber).toBe('S-1');
  });

  it('says who changed the medical notes, never what they say', async () => {
    const { asha } = await setup();
    const off = as(u.office.token);
    const history = async () => (await off.get(`/api/sis/students/${asha._id}/history`)).body.data;
    await off.patch(`/api/sis/students/${asha._id}`).send({ medical: { allergies: 'Peanuts' } });
    // The record form sends every field each time, so the same notes again are not a change.
    await off.patch(`/api/sis/students/${asha._id}`).send({ house: 'Blue', medical: { allergies: 'Peanuts ', conditions: '' } });
    await as(u.admin.token).patch(`/api/sis/students/${asha._id}`).send({ medical: { allergies: '' } });
    const rows = await history();
    expect(rows.map((r) => [r.by, r.changes.map((c) => [c.field, c.note || c.to])])).toEqual([
      ['admin T', [['Medical notes', 'changed']]],
      ['office T', [['House', 'Blue']]],
      ['office T', [['Medical notes', 'changed']]],
    ]);
    const saved = await require('../../../models/systemAuditEvent.model').find({ entityId: String(asha._id) }).setOptions({ skipTenantScope: true }).lean();
    expect(JSON.stringify([rows, saved])).not.toContain('Peanuts');
  });
});
