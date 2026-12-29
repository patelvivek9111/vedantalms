// Student welfare: discipline incidents and merits, counselling notes, health visits, early warning.
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@siswelfare.example.com';
const UPLOADS = path.join(__dirname, '../../../uploads');

let app;
let User;
let models;
let rootA;
const u = {};
let filesBefore;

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
  if (!fs.existsSync(UPLOADS)) fs.mkdirSync(UPLOADS);
  filesBefore = new Set(fs.readdirSync(UPLOADS));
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
  for (const f of fs.readdirSync(UPLOADS)) if (!filesBefore.has(f)) fs.rmSync(path.join(UPLOADS, f), { recursive: true, force: true });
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
    const r = await other.post('/api/sis/welfare/incidents').send({ studentIds: [String(s._id)], category: 'fighting', severity: 'serious', description: 'Pushed a classmate at lunch', place: 'Canteen' });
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
    expect((await as(u.parent.token).post(`/api/parent/children/${s._id}/conduct/${id}/acknowledge`)).status).toBe(200);
    const a = await as(u.admin.token).patch(`/api/sis/welfare/incidents/${id}`).send({ action: 'suspension', suspensionDays: 2, actionNote: 'Parents met', status: 'resolved' });
    expect(a.status).toBe(200);
    expect(a.body.data).toMatchObject({ status: 'resolved', suspensionDays: 2, resolvedByName: 'admin T' });

    // Parents see every report, but not who made it.
    const p = as(u.parent.token);
    const seen = (await p.get(`/api/parent/children/${s._id}/conduct`)).body.data.incidents;
    expect(seen).toHaveLength(2);
    expect(seen.find((i) => i.category === 'fighting')).toMatchObject({ action: 'suspension', suspensionDays: 2, acknowledgedAt: expect.any(String) });
    expect(seen[0].reportedBy).toBeUndefined();

    // A merit, and the student's summary.
    await o.post('/api/sis/welfare/incidents').send({ kind: 'merit', studentIds: [String(s._id)], category: 'helping', description: 'Helped a new student', severity: 'serious' });
    const sum = (await o.get(`/api/sis/welfare/students/${s._id}/conduct`)).body.data;
    // The Office's own merit and the serious concern, but not the teacher's minor one.
    expect(sum).toMatchObject({ merits: 1, concerns: 1, open: 1 });
    expect((await as(u.teacher.token).get(`/api/sis/welfare/students/${s._id}/conduct`)).body.data).toMatchObject({ merits: 1, concerns: 2 });
    // Parents cannot reach staff routes, and a parent cannot read another child.
    expect((await p.get('/api/sis/welfare/incidents')).status).toBe(403);
    expect((await p.get(`/api/parent/children/${new mongoose.Types.ObjectId()}/conduct`)).status).toBe(404);
  });

  describe('parent acknowledgement', () => {
    const report = async (students, extra = {}) =>
      (await as(u.teacher.token).post('/api/sis/welfare/incidents').send({ studentIds: students.map((x) => String(x._id)), category: 'late', description: 'x', ...extra })).body.data;
    const acknowledge = (s, id) => as(u.parent.token).post(`/api/parent/children/${s._id}/conduct/${id}/acknowledge`);
    const find = async (id, who = u.office) => (await as(who.token).get('/api/sis/welfare/incidents')).body.data.find((i) => i._id === id);
    const decide = (id, body) => as(u.office.token).patch(`/api/sis/welfare/incidents/${id}`).send(body);

    it.each([
      ['a merit', { kind: 'merit', category: 'helping' }],
      ['a minor concern', { severity: 'minor' }],
      ['a major concern', { severity: 'major' }],
    ])('closes %s without the Office', async (_name, extra) => {
      const { s } = await setup();
      const inc = await report([s], extra);
      expect(inc).toMatchObject({ status: 'open', shareWithParent: true, parents: [{ state: 'waiting' }] });
      expect((await as(u.parent.token).get('/api/parent/children')).body.data.children[0].toAcknowledge).toBe(1);
      const r = await acknowledge(s, inc._id);
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe('resolved');
      expect((await find(inc._id, u.teacher)).parents[0].state).toBe('acknowledged');
      expect((await as(u.parent.token).get('/api/parent/children')).body.data.children[0].toAcknowledge).toBe(0);
      // Doing it twice changes nothing.
      expect((await acknowledge(s, inc._id)).body.data.acknowledgedAt).toBe(r.body.data.acknowledgedAt);
    });

    it('needs both the parent and an action for a serious concern, in either order', async () => {
      const { s } = await setup();
      const first = await report([s], { severity: 'serious' });
      expect((await acknowledge(s, first._id)).body.data.status).toBe('open');
      expect((await decide(first._id, { status: 'resolved' })).body.code).toBe('ACTION_REQUIRED');
      expect((await decide(first._id, { action: 'parent_meeting' })).body.data).toMatchObject({ status: 'resolved', resolvedByName: 'office T' });

      const second = await report([s], { severity: 'serious' });
      expect((await decide(second._id, { action: 'warning', status: 'resolved' })).body.code).toBe('PARENT_PENDING');
      expect((await decide(second._id, { action: 'warning' })).body.data.status).toBe('open');
      expect((await acknowledge(s, second._id)).body.data.status).toBe('resolved');
    });

    it('lets only the admin close a serious concern the parent never answered, with an action and a reason', async () => {
      const { s } = await setup();
      const inc = await report([s], { severity: 'serious' });
      const body = { action: 'warning', status: 'resolved', closeReason: 'Called twice, no answer' };
      const asAdmin = (id, b) => as(u.admin.token).patch(`/api/sis/welfare/incidents/${id}`).send(b);
      expect((await decide(inc._id, body)).body.code).toBe('PARENT_PENDING');
      expect((await as(u.teacher.token).patch(`/api/sis/welfare/incidents/${inc._id}`).send(body)).status).toBe(403);
      expect((await asAdmin(inc._id, { ...body, closeReason: '  ' })).body.code).toBe('PARENT_PENDING');
      expect((await asAdmin(inc._id, { ...body, action: 'none' })).body.code).toBe('ACTION_REQUIRED');
      expect((await asAdmin(inc._id, body)).body.data).toMatchObject({ status: 'resolved', resolvedByName: 'admin T', closeReason: body.closeReason });

      // The parent can still read and acknowledge it, and is not shown the reason.
      const seen = (await as(u.parent.token).get(`/api/parent/children/${s._id}/conduct`)).body.data.incidents[0];
      expect(seen.closeReason).toBeUndefined();
      expect((await acknowledge(s, inc._id)).body.data).toMatchObject({ status: 'resolved', acknowledgedAt: expect.any(String) });
      expect((await asAdmin(inc._id, { status: 'open' })).body.data).toMatchObject({ status: 'open', closeReason: '' });
    });

    it('gives the Office and the admin serious concerns only', async () => {
      const { s } = await setup();
      const small = [await report([s], { kind: 'merit', category: 'helping' }), await report([s], { severity: 'minor' }), await report([s], { severity: 'major' })];
      const serious = await report([s], { severity: 'serious' });
      for (const who of [u.office, u.admin]) {
        expect((await as(who.token).get('/api/sis/welfare/incidents')).body.data.map((i) => i._id)).toEqual([serious._id]);
        for (const i of small) expect((await as(who.token).patch(`/api/sis/welfare/incidents/${i._id}`).send({ status: 'resolved' })).status).toBe(404);
      }
      expect((await as(u.teacher.token).get('/api/sis/welfare/incidents')).body.data).toHaveLength(4);
      expect((await as(u.parent.token).get(`/api/parent/children/${s._id}/conduct`)).body.data.incidents).toHaveLength(4);
    });

    it('lets the reporter send an older report to parents, and never hides one from them', async () => {
      const { s } = await setup();
      const old = await models.incident.create({ ...t(), studentIds: [s._id], date: new Date(), category: 'late', description: 'Before sharing was automatic', reportedBy: u.other.user._id });
      const change = (who, body) => as(who.token).patch(`/api/sis/welfare/incidents/${old._id}`).send(body);
      expect((await find(String(old._id), u.other)).canShare).toBe(true);
      expect((await find(String(old._id), u.teacher)).canShare).toBe(false);
      expect((await change(u.teacher, { shareWithParent: true })).status).toBe(403);
      expect((await change(u.other, { status: 'resolved' })).body.code).toBe('NOT_SHARED');
      expect((await change(u.other, { shareWithParent: true })).body.data).toMatchObject({ shareWithParent: true, canShare: false, parents: [{ state: 'waiting' }] });
      expect((await change(u.other, { shareWithParent: false })).status).toBe(400);
    });

    it('without a parent login, leaves a serious concern to the Office and the rest to the reporter', async () => {
      const { s } = await setup();
      await User.updateOne({ _id: u.parent.user._id }, { $set: { pendingPasswordSetup: true } }).setOptions({ skipTenantScope: true });
      const pending = await report([s], { severity: 'serious' });
      expect(pending.parents[0].state).toBe('no_account');
      expect((await decide(pending._id, { action: 'warning', status: 'resolved' })).body.data.status).toBe('resolved');

      await User.updateOne({ _id: u.parent.user._id }, { $set: { pendingPasswordSetup: false } }).setOptions({ skipTenantScope: true });
      const alone = await models.studentRecord.create({ ...t(), admissionNumber: 'S-9', firstName: 'Ravi', classLevel: '9', section: 'A' });
      const both = await report([s, alone]);
      expect(both.parents.map((x) => x.state)).toEqual(['waiting', 'no_account']);
      expect((await acknowledge(s, both._id)).body.data.status).toBe('open');
      expect((await decide(both._id, { status: 'resolved' })).status).toBe(404);
      const close = (who, id) => as(who.token).patch(`/api/sis/welfare/incidents/${id}`).send({ status: 'resolved' });
      expect((await close(u.teacher, both._id)).body.data).toMatchObject({ status: 'resolved', resolvedByName: 'teacher T' });

      // Not while a parent can still answer, and not a serious one.
      const waiting = await report([s]);
      expect(waiting.canClose).toBe(false);
      expect((await close(u.teacher, waiting._id)).body.code).toBe('PARENT_PENDING');
      const serious = await report([alone], { severity: 'serious' });
      expect(serious.canClose).toBe(false);
      expect((await close(u.teacher, serious._id)).status).toBe(403);
    });

    it('lets a parent acknowledge only reports about their own child', async () => {
      const { s } = await setup();
      const stranger = await models.studentRecord.create({ ...t(), admissionNumber: 'S-9', firstName: 'Ravi', classLevel: '9', section: 'A' });
      const inc = await report([stranger]);
      expect((await acknowledge(s, inc._id)).status).toBe(404);
      expect((await acknowledge(stranger, inc._id)).status).toBe(404);
      expect((await as(u.teacher.token).post(`/api/parent/children/${stranger._id}/conduct/${inc._id}/acknowledge`)).status).toBe(403);
    });
  });

  it('keeps files sent with a report to the people who may see the report', async () => {
    const { s } = await setup();
    const pdf = Buffer.from('%PDF-1.4\n%test\n%%EOF\n');
    const send = (body, files) => files.reduce((r, [name, type]) => r.attach('files', pdf, { filename: name, contentType: type }), as(u.teacher.token).post('/api/sis/welfare/incidents').field('report', JSON.stringify(body)));
    const body = { studentIds: [String(s._id)], category: 'late', description: 'See the letter' };

    const made = await send(body, [['letter.pdf', 'application/pdf'], ['second.pdf', 'application/pdf']]);
    expect(made.status).toBe(201);
    expect(made.body.data.attachments.map((a) => a.name)).toEqual(['letter.pdf', 'second.pdf']);
    const id = made.body.data._id;
    const fileId = made.body.data.attachments[0].fileAssetId;

    const staffPath = `/api/sis/welfare/incidents/${id}/files/${fileId}`;
    for (const [who, code] of [['teacher', 200], ['office', 404], ['admin', 404], ['other', 404], ['parent', 403]]) {
      expect([who, (await as(u[who].token).get(staffPath)).status]).toEqual([who, code]);
    }
    const p = as(u.parent.token);
    expect((await p.get(`/api/parent/children/${s._id}/conduct`)).body.data.incidents[0].attachments[0].name).toBe('letter.pdf');
    const opened = await p.get(`/api/parent/children/${s._id}/conduct/${id}/files/${fileId}`);
    expect(opened.status).toBe(200);
    expect(opened.headers['content-type']).toMatch('application/pdf');
    const grave = (await send({ ...body, severity: 'serious' }, [['letter.pdf', 'application/pdf']])).body.data;
    expect((await as(u.office.token).get(`/api/sis/welfare/incidents/${grave._id}/files/${grave.attachments[0].fileAssetId}`)).status).toBe(200);
    // A file is only reachable through its own report, and not through the general file route.
    const plain = (await as(u.teacher.token).post('/api/sis/welfare/incidents').send(body)).body.data;
    expect((await p.get(`/api/parent/children/${s._id}/conduct/${plain._id}/files/${fileId}`)).status).toBe(404);
    expect((await p.get(`/api/files/${fileId}/download`)).status).toBe(403);

    // A report that is turned away leaves nothing behind.
    const FileAsset = require('../../../models/fileAsset.model');
    const count = () => FileAsset.countDocuments({ rootAccountId: rootA._id }).setOptions({ skipTenantScope: true });
    const before = await count();
    expect((await send(body, [['notes.txt', 'text/plain']])).status).toBe(400);
    expect((await send({ ...body, description: '' }, [['letter.pdf', 'application/pdf']])).status).toBe(400);
    expect(await count()).toBe(before);
    expect(await models.incident.countDocuments({ rootAccountId: rootA._id })).toBe(3);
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
    await models.examMark.create({ ...base, subject: 'Mathematics', studentId: s._id, marks: { theory: 20 }, total: 20 });
    await models.examMark.create({ ...base, classSubjectId: new mongoose.Types.ObjectId(), subject: 'Science', studentId: s._id, marks: { theory: 70 }, total: 70 });
    await models.examMark.create({ ...base, subject: 'Mathematics', studentId: ok._id, marks: { theory: 80 }, total: 80 });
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
    const forOffice = (await as(u.office.token).get('/api/sis/welfare/early-warning')).body.data.rows;
    expect(forOffice).toHaveLength(1);
    expect(forOffice[0].flags.map((f) => f.code)).not.toContain('conduct');
    expect((await as(u.parent.token).get('/api/sis/welfare/early-warning')).status).toBe(403);
  });
});
