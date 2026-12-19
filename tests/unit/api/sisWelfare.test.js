// Student welfare: discipline incidents and merits, counselling notes, health visits, early warning.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@siswelfare.example.com';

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
  for (const m of ['studentRecord', 'guardian', 'guardianLink', 'schoolProfile', 'incident', 'counsellingNote', 'healthVisit', 'classGroup', 'classSubject', 'dailyAttendance', 'examMark']) models[m] = require(`../../../models/sis/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@siswelfare\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.teacher = await makeUser('teacher', 'teacher');
  u.other = await makeUser('other', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@siswelfare\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });

/** Class 9-A with `teacher` as class teacher, one student linked to `parent`. */
async function setup() {
  const cls = await models.classGroup.create({ ...t(), academicYear: '2026-27', classLevel: '9', section: 'A', classTeacherId: u.teacher.user._id });
  const s = await models.studentRecord.create({ ...t(), admissionNumber: 'S-1', firstName: 'Asha', lastName: 'Rao', gender: 'female', classLevel: '9', section: 'A', bloodGroup: 'B+', medical: { allergies: 'Peanuts' } });
  const g = await models.guardian.create({ ...t(), firstName: 'Meena', phone: '9800000000', userId: u.parent.user._id });
  await models.guardianLink.create({ ...t(), studentId: s._id, guardianId: g._id, relationship: 'mother' });
  return { cls, s };
}

describe('Discipline incidents and merits', () => {
  it('lets any teacher report, scopes what teachers see, keeps decisions with the Office and suspension with the admin', async () => {
    const { s } = await setup();
    const other = as(u.other.token);
    // A teacher who does not teach the class can still report what they saw.
    const r = await other.post('/api/sis/welfare/incidents').send({ studentIds: [String(s._id)], category: 'fighting', severity: 'major', description: 'Pushed a classmate at lunch', place: 'Canteen' });
    expect(r.status).toBe(201);
    const id = r.body.data._id;
    expect(r.body.data.students[0].firstName).toBe('Asha');
    // ...but cannot decide the action.
    expect((await other.patch(`/api/sis/welfare/incidents/${id}`).send({ action: 'warning' })).status).toBe(403);
    expect((await other.post('/api/sis/welfare/incidents').send({ studentIds: [String(s._id)], category: 'late', description: 'x', action: 'detention' })).body.data.action).toBe('none');

    // The class teacher sees it; the reporter sees it; a teacher with no link would not.
    expect((await as(u.teacher.token).get('/api/sis/welfare/incidents')).body.data).toHaveLength(2);
    const third = await makeUser('third', 'teacher');
    expect((await as(third.token).get('/api/sis/welfare/incidents')).body.data).toHaveLength(0);
    expect((await as(third.token).patch(`/api/sis/welfare/incidents/${id}`).send({ description: 'x' })).status).toBe(404);

    const o = as(u.office.token);
    expect((await o.patch(`/api/sis/welfare/incidents/${id}`).send({ action: 'suspension', suspensionDays: 2 })).status).toBe(403);
    const a = await as(u.admin.token).patch(`/api/sis/welfare/incidents/${id}`).send({ action: 'suspension', suspensionDays: 2, actionNote: 'Parents met', status: 'resolved' });
    expect(a.status).toBe(200);
    expect(a.body.data).toMatchObject({ status: 'resolved', suspensionDays: 2, resolvedByName: 'admin T' });

    // Parents see nothing until it is shared.
    const p = as(u.parent.token);
    expect((await p.get(`/api/parent/children/${s._id}/conduct`)).body.data.incidents).toHaveLength(0);
    await o.patch(`/api/sis/welfare/incidents/${id}`).send({ shareWithParent: true });
    const seen = (await p.get(`/api/parent/children/${s._id}/conduct`)).body.data.incidents;
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ category: 'fighting', action: 'suspension', suspensionDays: 2 });
    expect(seen[0].reportedBy).toBeUndefined();

    // A merit, and the student's summary.
    await o.post('/api/sis/welfare/incidents').send({ kind: 'merit', studentIds: [String(s._id)], category: 'helping', description: 'Helped a new student', severity: 'serious' });
    const sum = (await o.get(`/api/sis/welfare/students/${s._id}/conduct`)).body.data;
    expect(sum).toMatchObject({ merits: 1, concerns: 2, open: 2 });
    // Parents cannot reach staff routes, and a parent cannot read another child.
    expect((await p.get('/api/sis/welfare/incidents')).status).toBe(403);
    expect((await p.get(`/api/parent/children/${new mongoose.Types.ObjectId()}/conduct`)).status).toBe(404);
  });

  it('rejects unknown students and empty reports', async () => {
    const o = as(u.office.token);
    expect((await o.post('/api/sis/welfare/incidents').send({ studentIds: [], category: 'late', description: 'x' })).status).toBe(400);
    expect((await o.post('/api/sis/welfare/incidents').send({ studentIds: [String(new mongoose.Types.ObjectId())], category: 'late', description: 'x' })).status).toBe(404);
  });

  it('lets staff pick a class then scroll its roster; teachers only see their own classes', async () => {
    const { cls, s } = await setup();
    const o = as(u.office.token);
    const officeClasses = (await o.get('/api/sis/welfare/classes')).body.data;
    expect(officeClasses.some((c) => c.label === '9-A')).toBe(true);
    const roster = (await o.get(`/api/sis/welfare/classes/${cls._id}/students`)).body.data;
    expect(roster).toEqual(expect.arrayContaining([expect.objectContaining({ firstName: 'Asha', _id: String(s._id) })]));

    const teacherClasses = (await as(u.teacher.token).get('/api/sis/welfare/classes')).body.data;
    expect(teacherClasses.map((c) => c.label)).toEqual(['9-A']);
    expect((await as(u.teacher.token).get(`/api/sis/welfare/classes/${cls._id}/students`)).body.data[0].firstName).toBe('Asha');
    expect((await as(u.other.token).get('/api/sis/welfare/classes')).body.data).toHaveLength(0);
    expect((await as(u.other.token).get(`/api/sis/welfare/classes/${cls._id}/students`)).status).toBe(403);
  });
});

describe('Counselling notes', () => {
  it('lets only named counsellors read note text; the admin sees that notes exist and reads safeguarding ones', async () => {
    const { s } = await setup();
    const c = as(u.teacher.token);
    expect((await c.get(`/api/sis/welfare/students/${s._id}/counselling`)).status).toBe(403);
    expect((await as(u.office.token).put('/api/sis/welfare/staff').send({ counsellorIds: [String(u.teacher.user._id)] })).status).toBe(403);
    expect((await as(u.admin.token).put('/api/sis/welfare/staff').send({ counsellorIds: [String(u.parent.user._id)] })).status).toBe(400);
    expect((await as(u.admin.token).put('/api/sis/welfare/staff').send({ counsellorIds: [String(u.teacher.user._id)] })).body.data.counsellorIds).toEqual([String(u.teacher.user._id)]);

    const n1 = await c.post(`/api/sis/welfare/students/${s._id}/counselling`).send({ concern: 'family', notes: 'Parents separating; low mood', plan: 'Weekly check-in', nextDate: new Date(Date.now() + 86400000).toISOString() });
    expect(n1.status).toBe(201);
    await c.post(`/api/sis/welfare/students/${s._id}/counselling`).send({ concern: 'safety', notes: 'Disclosed a worry at home', safeguarding: true });

    const adminView = (await as(u.admin.token).get(`/api/sis/welfare/students/${s._id}/counselling`)).body.data;
    expect(adminView.access).toBe('admin');
    const plain = adminView.notes.find((n) => !n.safeguarding);
    expect(plain).toMatchObject({ readable: false, notes: null, concern: 'family' });
    expect(adminView.notes.find((n) => n.safeguarding)).toMatchObject({ readable: true, notes: 'Disclosed a worry at home' });

    expect((await as(u.office.token).get(`/api/sis/welfare/students/${s._id}/counselling`)).status).toBe(403);
    expect((await as(u.other.token).get(`/api/sis/welfare/students/${s._id}/counselling`)).status).toBe(403);
    expect((await as(u.admin.token).post(`/api/sis/welfare/students/${s._id}/counselling`).send({ notes: 'x' })).status).toBe(403);

    // The counsellor's own view, and a safeguarding flag cannot be quietly removed.
    const mine = (await c.get(`/api/sis/welfare/students/${s._id}/counselling`)).body.data;
    expect(mine.notes.every((n) => n.readable)).toBe(true);
    const sg = mine.notes.find((n) => n.safeguarding);
    expect((await c.patch(`/api/sis/welfare/counselling/${sg._id}`).send({ safeguarding: false })).body.data.safeguarding).toBe(true);
    const load = (await c.get('/api/sis/welfare/counselling')).body.data;
    expect(load.followUps).toHaveLength(1);
    expect(load.students[0]).toMatchObject({ sessions: 2, safeguarding: true });

    const AuditEvent = mongoose.model('SystemAuditEvent');
    expect(await AuditEvent.countDocuments({ action: 'sis.counselling.notes_read' }).setOptions({ skipTenantScope: true })).toBeGreaterThanOrEqual(2);
  });
});

describe('Health visits', () => {
  it('lets the Office and named nurses record visits, shows allergies, and tells parents when a child is sent home', async () => {
    const { s } = await setup();
    const nurse = as(u.other.token);
    expect((await nurse.post('/api/sis/welfare/health').send({ studentId: String(s._id), complaint: 'Headache' })).status).toBe(403);
    await as(u.admin.token).put('/api/sis/welfare/staff').send({ nurseIds: [String(u.other.user._id)] });
    const card = (await nurse.get(`/api/sis/welfare/students/${s._id}/health`)).body.data;
    expect(card.student.medical.allergies).toBe('Peanuts');
    expect(card.guardians[0]).toMatchObject({ name: 'Meena', relationship: 'mother', phone: '9800000000' });

    const v = await nurse.post('/api/sis/welfare/health').send({ studentId: String(s._id), complaint: 'Fever', temperatureC: 38.6, treatment: 'Rested', outcome: 'sent_home' });
    expect(v.status).toBe(201);
    expect(v.body.data.parentNotifiedAt).toBeTruthy();
    expect((await as(u.teacher.token).get('/api/sis/welfare/health')).status).toBe(403);
    expect((await as(u.office.token).get('/api/sis/welfare/health')).body.data).toHaveLength(1);
    const p = (await as(u.parent.token).get(`/api/parent/children/${s._id}/conduct`)).body.data.visits;
    expect(p[0]).toMatchObject({ complaint: 'Fever', outcome: 'sent_home', temperatureC: 38.6 });
  });
});

describe('Early warning', () => {
  it('flags low attendance, an absence streak, failing marks and repeated concerns, within the teacher’s own classes', async () => {
    const { cls, s } = await setup();
    const ok = await models.studentRecord.create({ ...t(), admissionNumber: 'S-2', firstName: 'Ravi', classLevel: '9', section: 'A' });
    const day = (n) => new Date(new Date().setUTCHours(0, 0, 0, 0) - n * 86400000);
    for (let n = 10; n >= 1; n -= 1) {
      await models.dailyAttendance.create({ ...t(), classGroupId: cls._id, academicYear: '2026-27', date: day(n), period: -1, markedBy: u.teacher.user._id, entries: [{ studentId: s._id, status: n <= 4 ? 'absent' : 'present' }, { studentId: ok._id, status: 'present' }] });
    }
    const base = { ...t(), examId: new mongoose.Types.ObjectId(), classGroupId: cls._id, classSubjectId: new mongoose.Types.ObjectId(), enteredBy: u.teacher.user._id, maxTotal: 100 };
    await models.examMark.create({ ...base, subject: 'Mathematics', studentId: s._id, total: 20 });
    await models.examMark.create({ ...base, classSubjectId: new mongoose.Types.ObjectId(), subject: 'Science', studentId: s._id, total: 70 });
    await models.examMark.create({ ...base, subject: 'Mathematics', studentId: ok._id, total: 80 });
    for (let i = 0; i < 3; i += 1) await models.incident.create({ ...t(), studentIds: [s._id], date: new Date(), category: 'late', description: 'Late', reportedBy: u.teacher.user._id });

    const r = (await as(u.teacher.token).get(`/api/sis/welfare/early-warning?classGroupId=${cls._id}`)).body.data;
    expect(r.rows).toHaveLength(1);
    const row = r.rows[0];
    expect(row.student.firstName).toBe('Asha');
    expect(row.level).toBe('high');
    expect(row.attendancePercent).toBe(60);
    expect(row.flags.map((f) => f.code).sort()).toEqual(['absent_streak', 'attendance', 'conduct', 'marks']);
    expect(row.flags.find((f) => f.code === 'marks').text).toMatch(/Mathematics/);
    expect(row.flags.find((f) => f.code === 'marks').text).not.toMatch(/Science/);

    expect((await as(u.other.token).get(`/api/sis/welfare/early-warning?classGroupId=${cls._id}`)).status).toBe(403);
    expect((await as(u.other.token).get('/api/sis/welfare/early-warning')).body.data.rows).toHaveLength(0);
    expect((await as(u.office.token).get('/api/sis/welfare/early-warning')).body.data.rows).toHaveLength(1);
    expect((await as(u.parent.token).get('/api/sis/welfare/early-warning')).status).toBe(403);
  });
});
