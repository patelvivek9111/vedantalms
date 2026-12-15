// Communication hub: circulars, who they reach, delivery log, read receipts and templates.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const { sendEmail } = require('../../../utils/emailService');

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@siscirc.example.com';
const YEAR = '2027-28';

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

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  models = {
    ClassGroup: require('../../../models/sis/classGroup.model'),
    StudentRecord: require('../../../models/sis/studentRecord.model'),
    Guardian: require('../../../models/sis/guardian.model'),
    GuardianLink: require('../../../models/sis/guardianLink.model'),
    Circular: require('../../../models/sis/circular.model'),
    CircularDelivery: require('../../../models/sis/circularDelivery.model'),
    MessageTemplate: require('../../../models/sis/messageTemplate.model'),
  };
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  sendEmail.mockClear();
  await Promise.all([User.deleteMany({ email: /@siscirc\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.ctA = await makeUser('teachera', 'teacher');
  u.ctB = await makeUser('teacherb', 'teacher');
  u.parent = await makeUser('parent', 'parent');
  u.student = await makeUser('student', 'student');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@siscirc\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

/** 6-A (teacher A): Asha (mother has login + email, student login), Bilal (father phone only). 6-B (teacher B): Chitra. */
async function setup() {
  const t = { rootAccountId: rootA._id, accountId: rootA._id };
  const a = await models.ClassGroup.create({ ...t, academicYear: YEAR, classLevel: '6', section: 'A', classTeacherId: u.ctA.user._id });
  const b = await models.ClassGroup.create({ ...t, academicYear: YEAR, classLevel: '6', section: 'B', classTeacherId: u.ctB.user._id });
  const asha = await models.StudentRecord.create({ ...t, admissionNumber: 'C-1', firstName: 'Asha', classLevel: '6', section: 'A', userId: u.student.user._id });
  const bilal = await models.StudentRecord.create({ ...t, admissionNumber: 'C-2', firstName: 'Bilal', classLevel: '6', section: 'A' });
  const chitra = await models.StudentRecord.create({ ...t, admissionNumber: 'C-3', firstName: 'Chitra', classLevel: '6', section: 'B' });
  const mom = await models.Guardian.create({ ...t, firstName: 'Mom', email: `mom${DOMAIN}`, userId: u.parent.user._id });
  const dad = await models.Guardian.create({ ...t, firstName: 'Dad', phone: '9876543210' });
  const other = await models.Guardian.create({ ...t, firstName: 'Other', email: `other${DOMAIN}` });
  await models.GuardianLink.create({ ...t, studentId: asha._id, guardianId: mom._id, relationship: 'mother' });
  await models.GuardianLink.create({ ...t, studentId: bilal._id, guardianId: dad._id, relationship: 'father' });
  await models.GuardianLink.create({ ...t, studentId: chitra._id, guardianId: other._id, relationship: 'mother', receivesCommunication: false });
  return { a, b, asha };
}

describe('Circulars', () => {
  it('sends to the whole school, logs each channel, and records reads', async () => {
    await setup();
    const draft = await as(u.office.token).post('/api/sis/circulars').send({
      title: 'Diwali holidays', body: 'School is closed from 1 to 5 November.', category: 'holiday', groups: ['parents', 'students'], channels: ['in_app', 'email', 'sms'],
    });
    expect(draft.status).toBe(201);
    const pv = (await as(u.office.token).post('/api/sis/circulars/preview').send({ groups: ['parents', 'students'] })).body.data;
    // Two parents (Other has messages off) and three students.
    expect(pv.byGroup).toMatchObject({ parents: 2, students: 3 });

    const sent = await as(u.office.token).post(`/api/sis/circulars/${draft.body.data._id}/send`);
    expect(sent.status).toBe(200);
    const r = sent.body.data;
    expect(r.total).toBe(5);
    expect(r.channels.in_app).toEqual({ sent: 2, failed: 0, skipped: 3 });
    expect(r.channels.email).toEqual({ sent: 2, failed: 0, skipped: 3 });
    expect(r.channels.sms.skipped).toBe(5);
    expect(sendEmail).toHaveBeenCalledTimes(2);

    // A second send is refused.
    expect((await as(u.office.token).post(`/api/sis/circulars/${draft.body.data._id}/send`)).status).toBe(409);
    expect((await as(u.office.token).patch(`/api/sis/circulars/${draft.body.data._id}`).send({ title: 'x' })).status).toBe(409);

    // The parent reads it in the parent app; the student in their inbox.
    const notices = (await as(u.parent.token).get('/api/parent/notices')).body.data;
    expect(notices.map((n) => n.title)).toEqual(['Diwali holidays']);
    expect((await as(u.parent.token).post(`/api/parent/notices/${notices[0]._id}/read`)).body.data.updated).toBe(1);
    expect((await as(u.student.token).get('/api/sis/circulars/inbox')).body.data).toHaveLength(1);
    const after = (await as(u.office.token).get(`/api/sis/circulars/${draft.body.data._id}/report`)).body.data;
    expect(after.read).toBe(1);
    expect((await as(u.office.token).get(`/api/sis/circulars/${draft.body.data._id}/report?filter=no_login`)).body.data.rows.map((x) => x.name).sort()).toEqual(['Bilal', 'Chitra', 'Dad']);
  });

  it('lets a class teacher write only to their own class', async () => {
    const { a, b } = await setup();
    const t = as(u.ctA.token);
    expect((await t.post('/api/sis/circulars').send({ title: 'x', body: 'y', scope: 'school' })).body.code).toBe('OFFICE_ONLY');
    expect((await t.post('/api/sis/circulars').send({ title: 'x', body: 'y', scope: 'classes', classGroupIds: [b._id] })).body.code).toBe('NOT_YOUR_CLASS');
    expect((await t.post('/api/sis/circulars').send({ title: 'x', body: 'y', scope: 'classes', classGroupIds: [a._id], groups: ['staff'] })).body.code).toBe('OFFICE_ONLY');
    const mine = await t.post('/api/sis/circulars').send({ title: 'PTM Saturday', body: 'Please come at 10.', scope: 'classes', classGroupIds: [a._id] });
    expect(mine.status).toBe(201);
    // Teacher B cannot see, change or send A's circular.
    expect((await as(u.ctB.token).get('/api/sis/circulars')).body.data).toHaveLength(0);
    expect((await as(u.ctB.token).post(`/api/sis/circulars/${mine.body.data._id}/send`)).status).toBe(404);
    const r = (await t.post(`/api/sis/circulars/${mine.body.data._id}/send`)).body.data;
    expect(r.total).toBe(2);
    // Students, parents and Parent logins cannot write.
    expect((await as(u.student.token).post('/api/sis/circulars').send({ title: 'x', body: 'y' })).status).toBe(403);
    expect((await as(u.parent.token).get('/api/sis/circulars/inbox')).status).toBe(403);
  });

  it('never reaches another school’s classes, people or circulars', async () => {
    await setup();
    const otherRoot = new mongoose.Types.ObjectId();
    const t = { rootAccountId: otherRoot, accountId: otherRoot };
    const foreignClass = await models.ClassGroup.create({ ...t, academicYear: YEAR, classLevel: '6', section: 'A' });
    const fs = await models.StudentRecord.create({ ...t, admissionNumber: 'X', firstName: 'Foreign', classLevel: '6', section: 'A' });
    const fg = await models.Guardian.create({ ...t, firstName: 'ForeignParent', email: `foreign${DOMAIN}` });
    await models.GuardianLink.create({ ...t, studentId: fs._id, guardianId: fg._id, relationship: 'mother' });
    const foreignCircular = await models.Circular.create({ ...t, title: 'F', body: 'F', createdBy: u.office.user._id });

    expect((await as(u.office.token).post('/api/sis/circulars').send({ title: 'x', body: 'y', scope: 'classes', classGroupIds: [foreignClass._id] })).status).toBe(404);
    expect((await as(u.office.token).post(`/api/sis/circulars/${foreignCircular._id}/send`)).status).toBe(404);
    expect((await as(u.office.token).get(`/api/sis/circulars/${foreignCircular._id}/report`)).status).toBe(404);
    const d = await as(u.office.token).post('/api/sis/circulars').send({ title: 'All', body: 'All', groups: ['parents'], channels: ['email'] });
    const r = (await as(u.office.token).post(`/api/sis/circulars/${d.body.data._id}/send`)).body.data;
    expect(r.rows.map((x) => x.name)).not.toContain('ForeignParent');
    expect(sendEmail.mock.calls.map((c) => c[0])).not.toContain(`foreign${DOMAIN}`);
  });

  it('manages templates (Office only)', async () => {
    const created = await as(u.office.token).post('/api/sis/message-templates').send({ name: 'PTM', title: 'Parent-teacher meeting', body: 'On Saturday at 10.' });
    expect(created.status).toBe(201);
    expect((await as(u.office.token).post('/api/sis/message-templates').send({ name: 'PTM', title: 'x', body: 'y' })).status).toBe(409);
    expect((await as(u.ctA.token).post('/api/sis/message-templates').send({ name: 'Mine', title: 'x', body: 'y' })).status).toBe(403);
    expect((await as(u.ctA.token).get('/api/sis/message-templates')).body.data).toHaveLength(1);
    expect((await as(u.office.token).delete(`/api/sis/message-templates/${created.body.data._id}`)).status).toBe(200);
  });
});
