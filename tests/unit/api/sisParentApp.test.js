// The parent app: Office gives a parent a login; the parent sees only their own children.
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
const DOMAIN = '@sisparent.example.com';
const YEAR = '2027-28';
const today = () => new Date().toISOString().slice(0, 10);

let app;
let User;
let Notification;
let models;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') };
};

async function login(email) {
  const res = await request(app).post('/api/auth/login').set('Host', HOST).send({ email, password: PW });
  return res.body.token;
}

async function makeUser(name, role) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  return { user, token: await login(`${name}${DOMAIN}`) };
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  Notification = require('../../../models/notification.model');
  models = {
    ClassGroup: require('../../../models/sis/classGroup.model'),
    StudentRecord: require('../../../models/sis/studentRecord.model'),
    Guardian: require('../../../models/sis/guardian.model'),
    GuardianLink: require('../../../models/sis/guardianLink.model'),
    DailyAttendance: require('../../../models/sis/dailyAttendance.model'),
    LeaveRequest: require('../../../models/sis/leaveRequest.model'),
    ConsentRecord: require('../../../models/sis/consentRecord.model'),
    ParentMessage: require('../../../models/sis/parentMessage.model'),
    AccountInvite: require('../../../models/accountInvite.model'),
  };
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([
    User.deleteMany({ email: /@sisparent\.example\.com$/i }),
    ...Object.entries(models).filter(([k]) => k !== 'ConsentRecord').map(([, m]) => m.deleteMany({})),
    models.ConsentRecord.collection.deleteMany({}),
  ]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.ct = await makeUser('classteacher', 'teacher');
  u.other = await makeUser('otherteacher', 'teacher');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisparent\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

/** Two children in 5-B for one mother; a third student who is not hers. */
async function setup() {
  const t = { rootAccountId: rootA._id, accountId: rootA._id };
  await models.ClassGroup.create({ ...t, academicYear: YEAR, classLevel: '5', section: 'B', classTeacherId: u.ct.user._id });
  const kid1 = await models.StudentRecord.create({ ...t, admissionNumber: 'P-1', firstName: 'Riya', classLevel: '5', section: 'B' });
  const kid2 = await models.StudentRecord.create({ ...t, admissionNumber: 'P-2', firstName: 'Kabir', classLevel: '5', section: 'B' });
  const stranger = await models.StudentRecord.create({ ...t, admissionNumber: 'P-3', firstName: 'Stranger', classLevel: '5', section: 'B' });
  const mom = await models.Guardian.create({ ...t, firstName: 'Meera', email: `meera${DOMAIN}` });
  for (const k of [kid1, kid2]) await models.GuardianLink.create({ ...t, studentId: k._id, guardianId: mom._id, relationship: 'mother' });
  return { kid1, kid2, stranger, mom };
}

/** Office grants access, then the parent sets a password through the invite link. */
async function parentLogin(mom) {
  const grant = await as(u.office.token).post(`/api/sis/guardians/${mom._id}/app-access`);
  expect(grant.status).toBe(200);
  const token = new URL(grant.body.data.inviteUrl).searchParams.get('token');
  const accept = await request(app).post('/api/auth/accept-invite').set('Host', HOST).send({ token, password: PW });
  expect(accept.status).toBe(200);
  return login(`meera${DOMAIN}`);
}

describe('Parent app', () => {
  it('lets the Office give access, and the parent sees only their children', async () => {
    const { kid1, stranger, mom } = await setup();
    expect((await as(u.ct.token).post(`/api/sis/guardians/${mom._id}/app-access`)).status).toBe(403);
    const token = await parentLogin(mom);
    const p = as(token);

    const kids = (await p.get('/api/parent/children')).body.data.children;
    expect(kids.map((k) => k.firstName).sort()).toEqual(['Kabir', 'Riya']);
    expect(kids[0].classLabel).toBe('5-B');

    // Someone else's child: nothing, whatever the route.
    for (const path of ['attendance', 'timetable', 'homework', 'leave', 'consents', 'messages']) {
      expect((await p.get(`/api/parent/children/${stranger._id}/${path}`)).status).toBe(404);
    }
    expect((await p.post(`/api/parent/children/${stranger._id}/leave`).send({ fromDate: today(), reason: 'x' })).status).toBe(404);

    // The rest of the API stays closed to parents.
    for (const path of ['/api/courses', '/api/sis/students', `/api/sis/students/${kid1._id}`, '/api/sis/attendance/my-classes', '/api/admin/users', '/api/inbox/conversations']) {
      expect([path, (await p.get(path)).status]).toEqual([path, 403]);
    }
    // Staff cannot use parent routes.
    expect((await as(u.ct.token).get('/api/parent/children')).status).toBe(403);

    // "Sees records in app" off (for example a custody order) hides that child.
    await models.GuardianLink.updateOne({ studentId: kid1._id }, { $set: { canViewRecords: false } });
    expect((await p.get('/api/parent/children')).body.data.children.map((k) => k.firstName)).toEqual(['Kabir']);
    expect((await p.get(`/api/parent/children/${kid1._id}/attendance`)).status).toBe(404);

    // Removing access cuts the parent off.
    expect((await as(u.office.token).delete(`/api/sis/guardians/${mom._id}/app-access`)).status).toBe(200);
    expect((await p.get('/api/parent/children')).status).toBe(404);
  });

  it('refuses access for a staff email and a guardian with no email', async () => {
    const { mom } = await setup();
    await models.Guardian.updateOne({ _id: mom._id }, { $set: { email: `classteacher${DOMAIN}` } });
    expect((await as(u.office.token).post(`/api/sis/guardians/${mom._id}/app-access`)).body.code).toBe('EMAIL_IN_USE');
    await models.Guardian.updateOne({ _id: mom._id }, { $set: { email: '' } });
    expect((await as(u.office.token).post(`/api/sis/guardians/${mom._id}/app-access`)).body.code).toBe('EMAIL_REQUIRED');
  });

  it('never reaches another school’s guardian or child', async () => {
    const { mom } = await setup();
    const otherRoot = new mongoose.Types.ObjectId();
    const t = { rootAccountId: otherRoot, accountId: otherRoot };
    const foreignKid = await models.StudentRecord.create({ ...t, admissionNumber: 'X-1', firstName: 'Foreign', classLevel: '5', section: 'B' });
    const foreignGuardian = await models.Guardian.create({ ...t, firstName: 'F', email: `foreign${DOMAIN}` });
    expect((await as(u.office.token).post(`/api/sis/guardians/${foreignGuardian._id}/app-access`)).status).toBe(404);
    const token = await parentLogin(mom);
    // Even a forged link row in another school is not used.
    await models.GuardianLink.create({ ...t, studentId: foreignKid._id, guardianId: mom._id, relationship: 'mother' });
    expect((await as(token).get(`/api/parent/children/${foreignKid._id}/attendance`)).status).toBe(404);
    expect((await as(token).get('/api/parent/children')).body.data.children).toHaveLength(2);
  });

  it('shows attendance, asks for leave, records consent', async () => {
    const { kid1, mom } = await setup();
    const token = await parentLogin(mom);
    const p = as(token);
    const cls = await models.ClassGroup.findOne({ classLevel: '5' });
    await models.DailyAttendance.create({
      rootAccountId: rootA._id, accountId: rootA._id, classGroupId: cls._id, academicYear: YEAR, date: new Date(`${today()}T00:00:00Z`), period: -1,
      entries: [{ studentId: kid1._id, status: 'absent' }], markedBy: u.ct.user._id,
    });
    const att = (await p.get(`/api/parent/children/${kid1._id}/attendance`)).body.data;
    expect(att.days).toEqual([{ date: today(), status: 'absent' }]);
    expect(att.overall.percent).toBe(0);
    expect((await p.get('/api/parent/children')).body.data.children.find((k) => k.firstName === 'Riya').todayStatus).toBe('absent');

    const leave = await p.post(`/api/parent/children/${kid1._id}/leave`).send({ fromDate: today(), reason: 'Fever', type: 'sick' });
    expect(leave.status).toBe(201);
    expect(leave.body.data.status).toBe('pending');
    expect(await Notification.countDocuments({ user: u.ct.user._id })).toBe(1);
    // The class teacher sees and approves it.
    const pending = (await as(u.ct.token).get('/api/sis/attendance/leave?status=pending')).body.data;
    expect(pending).toHaveLength(1);
    expect((await p.post(`/api/parent/children/${kid1._id}/leave/${leave.body.data._id}/cancel`)).status).toBe(200);
    expect((await p.post(`/api/parent/children/${kid1._id}/leave/${leave.body.data._id}/cancel`)).status).toBe(409);

    expect((await p.post(`/api/parent/children/${kid1._id}/consents`).send({ purpose: 'photo_publication', decision: 'refused' })).status).toBe(201);
    expect((await p.post(`/api/parent/children/${kid1._id}/consents`).send({ purpose: 'health_information', decision: 'granted' })).status).toBe(400);
    const consents = (await p.get(`/api/parent/children/${kid1._id}/consents`)).body.data;
    expect(consents.find((c) => c.purpose === 'photo_publication')).toMatchObject({ decision: 'refused', method: 'digital' });
  });

  it('carries messages between parent and class teacher only', async () => {
    const { kid1, mom } = await setup();
    const token = await parentLogin(mom);
    const p = as(token);
    const start = await p.post(`/api/parent/children/${kid1._id}/messages`).send({ subject: 'Homework', body: 'Riya missed the maths sheet.' });
    expect(start.status).toBe(201);
    const id = start.body.data._id;

    expect((await as(u.other.token).get('/api/sis/parent-messages')).body.data).toHaveLength(0);
    expect((await as(u.other.token).post(`/api/sis/parent-messages/${id}`).send({ body: 'hi' })).status).toBe(404);
    const inbox = (await as(u.ct.token).get('/api/sis/parent-messages')).body.data;
    expect(inbox).toHaveLength(1);
    expect(inbox[0].unread).toBe(true);
    expect(inbox[0].guardian.firstName).toBe('Meera');
    expect((await as(u.ct.token).post(`/api/sis/parent-messages/${id}`).send({ body: 'I will send it home today.' })).status).toBe(200);
    const forOffice = (await as(u.office.token).get('/api/sis/parent-messages')).body.data;
    expect(forOffice).toHaveLength(1);
    // The Office can tell which member of staff answered.
    expect(forOffice[0].messages[1].authorName).toContain(u.ct.user.firstName);

    const threads = (await p.get(`/api/parent/children/${kid1._id}/messages`)).body.data;
    expect(threads[0].unread).toBe(true);
    expect(threads[0].messages.map((m) => m.from)).toEqual(['parent', 'staff']);
    await as(u.ct.token).patch(`/api/sis/parent-messages/${id}`).send({ closed: true });
    expect((await p.post(`/api/parent/children/${kid1._id}/messages/${id}`).send({ body: 'thanks' })).status).toBe(409);
  });
});
