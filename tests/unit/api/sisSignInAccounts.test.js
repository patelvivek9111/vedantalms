// Students who can sign in but have no student record: listing them, and creating their records together.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = '@nosisrecord.example.com';
const HOST = 'localhost';
const LIST = '/api/sis/students/without-record';
const CREATE = '/api/sis/students/from-logins';
const any = { skipTenantScope: true };

let app;
let m;
let root;
let other;
const tokens = {};

const as = (who) => ({
  get: (p) => request(app).get(p).set('Host', HOST).set('Authorization', `Bearer ${tokens[who]}`),
  post: (p, body) => request(app).post(p).set('Host', HOST).set('Authorization', `Bearer ${tokens[who]}`).send(body),
});

async function makeUser(name, role, extra = {}) {
  const [firstName, lastName = 'T'] = name.split(' ');
  const user = await m.User.create({ firstName, lastName, email: `${name.replace(/[^a-z]+/gi, '').toLowerCase()}${DOMAIN}`, password: 'Password1!', role, rootAccountId: root._id, accountId: root._id, ...extra });
  const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
  await ensureAccountMembership({ user, rootAccountId: user.rootAccountId, role });
  return user;
}

async function clean() {
  await m.User.deleteMany({ email: /@nosisrecord\.example\.com$/i }).setOptions(any);
  for (const model of [m.StudentRecord, m.Enrollment, m.ClassGroup, m.ClassSubject, m.Program]) await model.deleteMany({}).setOptions(any);
  await m.Course.deleteMany({ title: /^NOREC / }).setOptions(any);
  await m.Account.deleteMany({ code: 'NORECB' });
}

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  m = {
    User: require('../../../models/user.model'),
    Account: require('../../../models/account.model'),
    Course: require('../../../models/course.model'),
    Enrollment: require('../../../models/enrollment.model'),
    Program: require('../../../models/program.model'),
    StudentRecord: require('../../../models/sis/studentRecord.model'),
    ClassGroup: require('../../../models/sis/classGroup.model'),
    ClassSubject: require('../../../models/sis/classSubject.model'),
  };
  await m.StudentRecord.init();
});

beforeEach(async () => {
  clearTenantCache();
  await clean();
  root = await ensureDefaultRootAccount();
  other = await m.Account.create({ name: 'Other school', code: 'NORECB', parentAccountId: null });
  for (const role of ['registrar', 'teacher']) {
    await makeUser(role, role);
    tokens[role] = (await request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${role}${DOMAIN}`, password: 'Password1!' })).body.token;
  }
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState === 1) await clean();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

describe('Students without a record', () => {
  it('lists only this school’s real students who have no record, and searches them', async () => {
    const asha = await makeUser('Asha Rao', 'student');
    const linked = await makeUser('Linked Rao', 'student');
    await makeUser('Preview Rao', 'student', { isTestStudent: true });
    await makeUser('Away Rao', 'student', { rootAccountId: other._id, accountId: other._id });
    await makeUser('Ravi -', 'student', { accountStatus: 'suspended' });
    await as('registrar').post('/api/sis/students', { firstName: 'Linked', userId: String(linked._id) });

    const mine = (res) => res.body.data.filter((a) => a.email.endsWith(DOMAIN)).map((a) => a.firstName);
    const all = await as('registrar').get(`${LIST}?limit=100`);
    expect(all.status).toBe(200);
    expect(mine(all)).toEqual(['Asha', 'Ravi']);
    expect(all.body.data.find((a) => a.firstName === 'Ravi')).toMatchObject({ lastName: '', suspended: true });
    const found = await as('registrar').get(`${LIST}?search=asha%20rao`);
    expect(found.body.data.map((a) => a._id)).toEqual([String(asha._id)]);
    expect(found.body.pagination.total).toBe(1);

    expect((await as('teacher').get(LIST)).status).toBe(403);
    expect((await as('teacher').post(CREATE, { userIds: [String(asha._id)] })).status).toBe(403);
  });

  it('creates linked records in a class, keeps what the login has, and adds the class courses', async () => {
    const { schoolYear } = require('../../../services/sis/courseEnrollment.service');
    const { activateEnrollment } = require('../../../services/registrar/enrollmentWrite.service');
    const own = { rootAccountId: root._id, accountId: root._id };
    const teacher = await m.User.findOne({ email: `teacher${DOMAIN}` });
    const asha = await makeUser('Asha Rao', 'student', { studentProfile: { admissionNumber: 'OLD-7', dateOfBirth: new Date('2012-05-01'), address: { city: 'Pune' } } });
    const meera = await makeUser('Meera Rao', 'student');
    const before = await m.User.findById(asha._id).lean();
    const [joined, maths] = await m.Course.create([
      { title: 'NOREC Art', description: 'x', instructor: teacher._id, ...own },
      { title: 'NOREC Maths', description: 'x', instructor: teacher._id, ...own },
    ]);
    await activateEnrollment({ course: joined, studentId: asha._id, actorId: teacher._id, source: 'teacher' });
    const cls = await m.ClassGroup.create({ classLevel: '8', section: 'A', academicYear: schoolYear(), ...own });
    await m.ClassSubject.create({ classGroupId: cls._id, subject: 'Maths', lmsCourseId: maths._id, ...own });

    const body = { userIds: [String(asha._id), String(meera._id)], classLevel: '8', section: 'A' };
    const res = await as('registrar').post(CREATE, body);
    expect(res.status).toBe(201);
    expect(res.body.data.skipped).toEqual([]);
    expect(res.body.data.created.map((c) => c.name)).toEqual(['Asha Rao', 'Meera Rao']);

    const rec = await m.StudentRecord.findOne({ userId: asha._id }).setOptions(any).lean();
    expect(rec).toMatchObject({ admissionNumber: 'OLD-7', classLevel: '8', section: 'A', status: 'enrolled', classYear: schoolYear(), contact: { email: asha.email }, address: { city: 'Pune' } });
    expect(rec.dateOfBirth.toISOString()).toContain('2012-05-01');
    const after = await m.User.findById(asha._id).lean();
    for (const k of ['email', 'password', 'accountStatus', 'role']) expect(after[k]).toEqual(before[k]);
    expect((await m.User.findById(meera._id).lean()).studentProfile.admissionNumber).toMatch(/^ADM-/);
    const on = await m.Enrollment.find({ studentId: asha._id, status: 'active' }).setOptions(any).lean();
    expect(on.map((e) => String(e.lmsCourseId)).sort()).toEqual([String(joined._id), String(maths._id)].sort());

    // Pressing the button twice does not make a second record.
    const again = await as('registrar').post(CREATE, body);
    expect(again.body.data.created).toEqual([]);
    expect(again.body.data.skipped).toHaveLength(2);
    expect(await m.StudentRecord.countDocuments({}).setOptions(any)).toBe(2);
  });

  it('does not make a second record for a student who already has one without a login', async () => {
    const byEmail = await makeUser('Asha Rao', 'student');
    const byName = await makeUser('Meera Rao', 'student');
    const suspended = await makeUser('Ravi Rao', 'student', { accountStatus: 'suspended' });
    const away = await makeUser('Away Rao', 'student', { rootAccountId: other._id, accountId: other._id });
    await as('registrar').post('/api/sis/students', { firstName: 'A', admissionNumber: 'S-1', contact: { email: byEmail.email } });
    await as('registrar').post('/api/sis/students', { firstName: 'MEERA', lastName: 'Rao', admissionNumber: 'S-2' });

    const rows = (await as('registrar').get(`${LIST}?search=rao`)).body.data;
    const matchOf = (u) => rows.find((r) => r._id === String(u._id)).match;
    expect(matchOf(byEmail)).toMatchObject({ admissionNumber: 'S-1', sure: true });
    expect(matchOf(byName)).toMatchObject({ admissionNumber: 'S-2', sure: false });
    expect(matchOf(suspended)).toBeNull();

    const res = await as('registrar').post(CREATE, { userIds: [byEmail, byName, suspended, away].map((u) => String(u._id)) });
    // Two students can share a name, so staff may still go ahead with that one.
    expect(res.body.data.created.map((c) => c.userId)).toEqual([String(byName._id)]);
    expect(res.body.data.skipped.map((s) => s.userId)).toEqual([byEmail, suspended, away].map((u) => String(u._id)));
    expect(res.body.data.skipped[2].name).toBe('A student');
  });

  it('places college students in a programme and semester, and stops before creating anything if that is wrong', async () => {
    const asha = await makeUser('Asha Rao', 'student', { studentProfile: { batch: '2026' } });
    const program = await m.Program.create({ code: 'BSC', name: 'BSc', level: 'ug', durationTerms: 6, rootAccountId: root._id, accountId: root._id });
    const body = { userIds: [String(asha._id)], programId: String(program._id) };
    expect((await as('registrar').post(CREATE, { ...body, semester: 9 })).status).toBe(400);
    expect((await as('registrar').post(CREATE, body)).status).toBe(400);
    expect((await as('registrar').post(CREATE, { userIds: [] })).status).toBe(400);
    expect(await m.StudentRecord.countDocuments({}).setOptions(any)).toBe(0);
    expect((await as('registrar').post(CREATE, { ...body, semester: 3 })).body.data.created).toHaveLength(1);
    const rec = await m.StudentRecord.findOne({ userId: asha._id }).setOptions(any).lean();
    expect(String(rec.programId)).toBe(String(program._id));
    expect(rec.college).toMatchObject({ semester: 3, batch: '2026' });
  });
});
