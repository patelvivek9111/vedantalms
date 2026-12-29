// A student who leaves loses their login and courses, keeps their transcript, and gets it all back if the leaving is undone.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@sisleaving.example.com';

let app;
let User;
let Course;
let Enrollment;
let models;
let rootA;
let t;
const u = {};

const login = (name) => request(app).post('/api/auth/login').set('Host', HOST).send({ email: `${name}${DOMAIN}`, password: PW });
const as = (who) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${u[who].token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch') };
};
async function makeUser(name, role) {
  const user = await User.create({ firstName: name, lastName: 'T', email: `${name}${DOMAIN}`, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
  await require('../../../services/tenancy/accountMembership.service').ensureAccountMembership({ user, rootAccountId: rootA._id, role });
  return { user, token: (await login(name)).body.token };
}
const clean = async () => {
  const ids = await User.find({ email: /@sisleaving\.example\.com$/i }).distinct('_id');
  await Course.deleteMany({ instructor: { $in: ids } });
  await Enrollment.deleteMany({ studentId: { $in: ids } });
  await User.deleteMany({ _id: { $in: ids } });
};

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  Course = require('../../../models/course.model');
  Enrollment = require('../../../models/enrollment.model');
  models = {};
  for (const m of ['studentRecord', 'promotionRecord', 'guardian', 'guardianLink', 'certificate', 'classGroup', 'dailyAttendance', 'sisCounter']) models[m] = require(`../../../models/sis/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

let record;
let course;
let club;
beforeEach(async () => {
  clearTenantCache();
  await Promise.all([clean(), ...Object.values(models).map((m) => m.deleteMany({}))]);
  rootA = await ensureDefaultRootAccount();
  t = { rootAccountId: rootA._id, accountId: rootA._id };
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.teacher = await makeUser('teacher', 'teacher');
  u.asha = await makeUser('asha', 'student');
  const sid = u.asha.user._id;
  record = await models.studentRecord.create({ ...t, admissionNumber: 'L-1', firstName: 'Asha', classLevel: '7', section: 'A', userId: sid, admissionDate: new Date('2025-04-01') });
  const base = { ...t, description: 'A course for testing', instructor: u.teacher.user._id, published: true, semester: { term: 'Fall', year: 2026 } };
  course = await Course.create({ ...base, title: 'Algebra', students: [sid] });
  club = await Course.create({ ...base, title: 'Club', waitlist: [{ student: sid, position: 1 }], enrollmentRequests: [{ student: sid, status: 'pending' }] });
});
afterEach(clean);
afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const leave = () => as('office').post(`/api/sis/students/${record._id}/certificates`).send({ type: 'tc', reason: 'Moved', leavingDate: '2026-12-29' });
const onCourse = async (c = course) => (await Course.findById(c._id).lean()).students.map(String).includes(String(u.asha.user._id));
const rootTranscript = () => require('../../../services/transcriptIssuance.service').buildTranscriptHashPayload(u.asha.user._id, 'Fall', 2026, { rootAccountId: rootA._id });

describe('Access after leaving', () => {
  it('ends with the transfer certificate and comes back when it is cancelled', async () => {
    expect((await as('asha').get(`/api/courses/${course._id}`)).status).toBe(200);
    const tc = (await leave()).body.data;

    const refused = await login('asha');
    expect(refused.status).toBe(403);
    expect(refused.body.message).toMatch(/school record is closed/);
    expect((await as('asha').get(`/api/courses/${course._id}`)).status).toBe(403);
    expect(await onCourse()).toBe(false);
    const list = (await as('teacher').get(`/api/courses/${course._id}/students`)).body;
    expect(JSON.stringify(list)).not.toContain(String(u.asha.user._id));
    const after = await Course.findById(club._id).lean();
    expect([after.waitlist, after.enrollmentRequests]).toEqual([[], []]);
    // The transcript still lists the course.
    expect((await rootTranscript()).courses.map((c) => c.title)).toEqual(['Algebra']);

    expect((await as('admin').post(`/api/sis/certificates/${tc._id}/cancel`).send({ reason: 'Family stayed' })).status).toBe(200);
    expect((await login('asha')).status).toBe(200);
    expect(await onCourse()).toBe(true);
    expect(await onCourse(club)).toBe(false);
    expect((await rootTranscript()).courses).toHaveLength(1);
  });

  it('follows the status on the student record', async () => {
    const set = (status) => as('office').patch(`/api/sis/students/${record._id}`).send({ status });
    expect((await set('withdrawn')).status).toBe(200);
    expect((await login('asha')).status).toBe(403);
    expect(await onCourse()).toBe(false);
    await set('enrolled');
    expect((await login('asha')).status).toBe(200);
    expect(await onCourse()).toBe(true);
    // Passing out keeps the login until the transfer certificate is issued.
    await set('alumni');
    expect((await login('asha')).status).toBe(200);
    expect((await leave()).status).toBe(201);
    expect((await login('asha')).status).toBe(403);
  });

  it('does not give back a login the admin suspended, or a course the teacher dropped', async () => {
    await as('teacher').post(`/api/courses/${course._id}/unenroll`).send({ studentId: String(u.asha.user._id) });
    await as('admin').patch(`/api/admin/users/${u.asha.user._id}/status`).send({ status: 'suspended' });
    const tc = (await leave()).body.data;
    await as('admin').post(`/api/sis/certificates/${tc._id}/cancel`).send({ reason: 'Mistake' });
    expect((await login('asha')).body.message).toMatch(/suspended/);
    expect(await onCourse()).toBe(false);
  });

  it('closes students who left earlier, only when told to', async () => {
    await models.studentRecord.updateOne({ _id: record._id }, { $set: { status: 'transferred' } });
    const { run } = require('../../../scripts/ops/end-left-student-access');
    jest.spyOn(console, 'log').mockImplementation(() => {});
    expect(await run()).toBe(1);
    expect((await login('asha')).status).toBe(200);
    await run({ apply: true });
    expect((await login('asha')).status).toBe(403);
    expect(await run()).toBe(0);
    console.log.mockRestore();
  });
});

describe('Past students who can still sign in', () => {
  const URL = '/api/sis/students/end-left-access';
  const listed = async () => (await as('office').get('/api/sis/students?login=left')).body.data.map((s) => s.admissionNumber);

  it('lists them for the Office, and ends only the ones chosen', async () => {
    expect(await listed()).toEqual([]);
    // Enrolled, so ending access does nothing.
    expect((await as('office').post(URL).send({ studentIds: [record._id] })).body.data.ended).toBe(0);
    expect((await login('asha')).status).toBe(200);

    u.ravi = await makeUser('ravi', 'student');
    await models.studentRecord.create({ ...t, admissionNumber: 'L-2', firstName: 'Ravi', classLevel: '7', section: 'A', userId: u.ravi.user._id, status: 'withdrawn' });
    await models.studentRecord.create({ ...t, rootAccountId: new mongoose.Types.ObjectId(), admissionNumber: 'X-1', firstName: 'Other', userId: new mongoose.Types.ObjectId(), status: 'withdrawn' });
    await models.studentRecord.updateOne({ _id: record._id }, { $set: { status: 'transferred' } });
    expect((await listed()).sort()).toEqual(['L-1', 'L-2']);
    expect((await login('asha')).status).toBe(200);

    expect((await as('teacher').get('/api/sis/students?login=left')).status).toBe(403);
    expect((await as('teacher').post(URL).send({ studentIds: [record._id] })).status).toBe(403);
    expect((await as('office').post(URL).send({})).status).toBe(400);
    const done = await as('office').post(URL).send({ studentIds: [record._id] });
    expect([done.status, done.body.data.ended]).toEqual([200, 1]);
    expect([(await login('asha')).status, (await login('ravi')).status]).toEqual([403, 200]);
    expect(await onCourse()).toBe(false);
    expect(await listed()).toEqual(['L-2']);
  });
});

describe('Certificate details', () => {
  it('issues one transfer certificate when two staff press at once, and skips no number', async () => {
    const both = await Promise.all([leave(), leave()]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(both.find((r) => r.status === 409).body.code).toBe('TC_EXISTS');
    expect(await models.certificate.countDocuments({ type: 'tc' })).toBe(1);
    expect((await as('admin').post(`/api/sis/students/${record._id}/certificates`).send({ type: 'tc', duplicate: true, reason: 'Lost' })).status).toBe(201);
  });

  it('names a lone parent once', async () => {
    const g = await models.guardian.create({ ...t, firstName: 'Meera' });
    await models.guardianLink.create({ ...t, studentId: record._id, guardianId: g._id, relationship: 'mother' });
    const c = (await as('office').post(`/api/sis/students/${record._id}/certificates`).send({ type: 'bonafide', purpose: 'Passport' })).body.data;
    expect(c.data).toMatchObject({ mother: 'Meera', father: '' });
  });

  it('gives the class studied in the year it names, after year end has moved the student up', async () => {
    const now = new Date();
    const y = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    const year = `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
    const old = await models.classGroup.create({ ...t, academicYear: year, classLevel: '6', section: 'B' });
    await models.dailyAttendance.create({ ...t, classGroupId: old._id, academicYear: year, date: new Date('2026-12-01'), period: -1, markedBy: u.office.user._id, entries: [{ studentId: record._id, status: 'present' }] });
    await models.promotionRecord.create({ ...t, academicYear: year, studentId: record._id, fromClass: '6', fromSection: 'B', toClass: '7', toSection: 'A', result: 'promoted', decidedBy: u.office.user._id });
    const c = (await as('office').post(`/api/sis/students/${record._id}/certificates`).send({ type: 'bonafide', purpose: 'Bank' })).body.data;
    expect(c.data).toMatchObject({ classLevel: '6', classWords: 'Sixth', section: 'B', academicYear: year });
    // The transfer certificate counts attendance from the class they were really in.
    const tc = (await as('office').post(`/api/sis/students/${record._id}/certificates`).send({ type: 'tc', reason: 'Moved', leavingDate: now.toISOString().slice(0, 10) })).body.data;
    expect(tc.data).toMatchObject({ classLevel: '6', section: 'B', workingDays: 1, daysPresent: 1 });
  });
});
