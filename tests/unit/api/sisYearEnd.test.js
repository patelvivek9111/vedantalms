// Year end (next year's classes, moving and passing out, undo, bills) and a student leaving.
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
const DOMAIN = '@sisyearend.example.com';
const YEAR = '2026-27';
const NEXT = '2027-28';

let app;
let User;
let models;
let rootA;
let t;
const u = {};

const as = (who) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${u[who].token}`);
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
  for (const m of ['classGroup', 'studentRecord', 'promotionRecord', 'feeHead', 'feeStructure', 'feeDemand', 'certificate', 'libraryLoan', 'admissionCycle', 'admissionApplication', 'sisCounter']) {
    models[m] = require(`../../../models/sis/${m}.model`);
  }
  models.notification = require('../../../models/notification.model');
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  // Accountants left by other suites in this shared database would be told about the dues too.
  await Promise.all([User.deleteMany({ $or: [{ email: /@sisyearend\.example\.com$/i }, { role: 'accountant' }] }), ...Object.values(models).map((m) => m.deleteMany({}))]);
  rootA = await ensureDefaultRootAccount();
  t = { rootAccountId: rootA._id, accountId: rootA._id };
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.teacher = await makeUser('teacher', 'teacher');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisyearend\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

let n = 0;
const student = (firstName, classLevel, section = 'A', extra = {}) =>
  models.studentRecord.create({ ...t, admissionNumber: `Y-${(n += 1)}`, firstName, classLevel, section, rollNumber: '5', admissionDate: new Date('2025-04-01'), ...extra });
const classes = (year, list) => models.classGroup.create(list.map(([classLevel, section]) => ({ ...t, academicYear: year, classLevel, section, room: 'R1', capacity: 40 })));
const overview = async () => (await as('office').get(`/api/sis/year-end?year=${YEAR}`)).body.data;
const detail = async (label) => {
  const c = (await overview()).classes.find((x) => x.label === label);
  return (await as('office').get(`/api/sis/year-end/classes/${c._id}`)).body.data;
};
const confirm = (d, to = {}) =>
  as('office').post(`/api/sis/year-end/classes/${d.class._id}`).send({ moves: d.waiting.map((s) => ({ studentId: s._id, to: to[s.firstName] || d.suggested })) });
const read = (s) => models.studentRecord.findById(s._id).lean();

describe('Year end', () => {
  it('copies the classes, moves each class once, keeps back who the Office chooses, and passes out the last class', async () => {
    await classes(YEAR, [['6', 'B'], ['7', 'B'], ['12', 'A']]);
    const [aarav, ishaan, diya, kabir] = await Promise.all([student('Aarav', '6', 'B'), student('Ishaan', '6', 'B'), student('Diya', '7', 'B'), student('Kabir', '12')]);
    expect((await as('teacher').get('/api/sis/year-end')).status).toBe(403);

    const made = await as('office').post('/api/sis/year-end/classes').send({ year: YEAR });
    expect(made.body.data).toEqual({ created: 3, year: NEXT });
    expect((await as('office').post('/api/sis/year-end/classes').send({ year: YEAR })).body.data.created).toBe(0);
    expect(await models.classGroup.findOne({ academicYear: NEXT, classLevel: '6' }).lean()).toMatchObject({ section: 'B', room: 'R1', capacity: 40 });

    const six = await detail('6-B');
    const next = Object.fromEntries((await overview()).nextClasses.map((c) => [c.label, c._id]));
    expect(six.suggested).toBe(next['7-B']);
    expect((await confirm(six, { Ishaan: next['6-B'] })).body.data.moved).toBe(2);
    expect(await read(aarav)).toMatchObject({ classLevel: '7', section: 'B', rollNumber: '' });
    expect(await read(ishaan)).toMatchObject({ classLevel: '6', section: 'B' });
    expect((await models.promotionRecord.findOne({ studentId: ishaan._id }).lean()).result).toBe('detained');

    // Aarav now sits in 7-B, but is not moved up a second time with it.
    const seven = await detail('7-B');
    expect(seven.waiting.map((s) => s.firstName)).toEqual(['Diya']);
    expect((await confirm(six)).status).toBe(409);
    expect((await overview()).classes.map((c) => [c.label, c.waiting, c.decided, c.passesOut])).toEqual([['6-B', 0, 2, false], ['7-B', 1, 0, false], ['12-A', 1, 0, true]]);

    const twelve = await detail('12-A');
    expect(twelve.suggested).toBe('out');
    await confirm(twelve);
    const left = await read(kabir);
    expect(left.status).toBe('alumni');
    expect(left.leftDate).toBeTruthy();
    expect((await read(diya)).classLevel).toBe('7');
  });

  it('asks staff to choose when a class splits, and moves nobody until every row is right', async () => {
    await classes(YEAR, [['10', 'A']]);
    await classes(NEXT, [['10', 'A'], ['11', 'SCI'], ['11', 'COM']]);
    const [a, b] = await Promise.all([student('Asha', '10'), student('Bilal', '10')]);
    const ten = await detail('10-A');
    expect(ten.nextLevel).toBe('11');
    expect(ten.suggested).toBe('');
    const sci = (await overview()).nextClasses.find((c) => c.section === 'SCI')._id;
    expect((await confirm(ten, { Asha: sci })).body.code).toBe('CLASS_REQUIRED');
    expect(await models.promotionRecord.countDocuments({})).toBe(0);
    expect((await confirm(ten, { Asha: sci, Bilal: 'out' })).status).toBe(200);
    expect(await read(a)).toMatchObject({ classLevel: '11', section: 'SCI' });
    expect((await read(b)).status).toBe('alumni');
  });

  it('passes out the top class of a school that ends early, unless next year adds a class above it', async () => {
    await classes(YEAR, [['7', 'A'], ['8', 'A']]);
    await student('Tara', '8');
    expect((await detail('8-A')).suggested).toBe('out');
    const [nine] = await classes(NEXT, [['9', 'A']]);
    expect((await detail('8-A')).suggested).toBe(String(nine._id));
  });

  it('leaves out children already admitted for next year, and lists students in no class', async () => {
    await classes(YEAR, [['1', 'A']]);
    await classes(NEXT, [['1', 'A'], ['2', 'A']]);
    const now = await student('Now', '1');
    const joined = await student('Joiner', '1');
    await student('April', '1', 'A', { admissionDate: new Date('2027-04-05') });
    await student('Lost', '4', 'Z');
    const cycle = await models.admissionCycle.create({ ...t, name: '2027-28' });
    await models.admissionApplication.create({ ...t, cycleId: cycle._id, applicationNumber: 'A-1', classLevel: '1', stage: 'enrolled', applicant: { firstName: 'Joiner' }, studentRecordId: joined._id });
    const one = await detail('1-A');
    expect(one.waiting.map((s) => s.firstName)).toEqual(['Now']);
    expect((await overview()).noClass).toEqual([expect.objectContaining({ name: 'Lost', label: '4-Z' })]);
    const r = await as('office').post(`/api/sis/year-end/classes/${one.class._id}`).send({ moves: [{ studentId: joined._id, to: 'out' }] });
    expect(r.status).toBe(409);
    expect((await read(joined)).status).toBe('enrolled');
    expect((await read(now)).classLevel).toBe('1');
  });

  it('undoes a decision until bills or a transfer certificate depend on it', async () => {
    await classes(YEAR, [['6', 'A'], ['12', 'A']]);
    await classes(NEXT, [['6', 'A'], ['7', 'A'], ['12', 'A']]);
    const [a, k] = await Promise.all([student('Asha', '6'), student('Kabir', '12')]);
    await confirm(await detail('6-A'));
    await confirm(await detail('12-A'));
    const undo = (s) => as('office').post(`/api/sis/year-end/students/${s._id}/undo`).send({ year: YEAR });

    expect((await undo(k)).status).toBe(200);
    expect(await read(k)).toMatchObject({ status: 'enrolled', classLevel: '12', leftDate: null });
    expect((await undo(k)).status).toBe(404);

    const head = await models.feeHead.create({ ...t, name: 'Tuition' });
    const plan = await models.feeStructure.create({ ...t, name: 'Tuition 27', academicYear: NEXT, classLevels: ['7'], status: 'published', createdBy: u.admin.user._id, instalments: [{ label: 'Term 1', dueDate: new Date('2027-06-10'), lines: [{ feeHeadId: head._id, amount: 100000 }] }] });
    expect((await overview()).plans).toEqual([expect.objectContaining({ name: 'Tuition 27', students: 1, waiting: 1 })]);
    await as('admin').post(`/api/fees/structures/${plan._id}/apply`);
    expect((await overview()).plans[0].waiting).toBe(0);
    expect((await undo(a)).body.code).toBe('BILLED');
    await models.feeDemand.deleteMany({});
    expect((await undo(a)).status).toBe(200);
    expect(await read(a)).toMatchObject({ classLevel: '6', section: 'A', rollNumber: '5' });
  });

  it('never shows or changes another school', async () => {
    const other = new mongoose.Types.ObjectId();
    const f = { rootAccountId: other, accountId: other };
    const c = await models.classGroup.create({ ...f, academicYear: YEAR, classLevel: '6', section: 'A' });
    const s = await models.studentRecord.create({ ...f, admissionNumber: 'F', firstName: 'Foreign', classLevel: '6', section: 'A' });
    expect((await overview()).classes).toEqual([]);
    expect((await overview()).noClass).toEqual([]);
    expect((await as('office').get(`/api/sis/year-end/classes/${c._id}`)).status).toBe(404);
    expect((await as('office').get(`/api/sis/students/${s._id}/leaving`)).status).toBe(404);
    expect((await as('office').post(`/api/sis/students/${s._id}/leaving`).send({ kind: 'transferred', reason: 'x' })).status).toBe(404);
  });
});

describe('Leaving', () => {
  const owe = (s) => models.feeDemand.create({ ...t, studentId: s._id, academicYear: YEAR, label: 'Term 2', dueDate: new Date('2027-01-10'), lines: [], total: 1500000 });
  const body = { kind: 'transferred', reason: 'Family moving to Pune', leavingDate: '2027-02-15', character: true };

  it('previews without issuing, then issues both certificates and closes the record', async () => {
    const s = await student('Asha', '9');
    const o = as('office');
    expect((await o.get(`/api/sis/students/${s._id}/leaving`)).body.data).toMatchObject({ due: 0, booksOut: null, tc: null, suggested: 'transferred' });
    const pv = (await o.post(`/api/sis/students/${s._id}/leaving/preview`).send(body)).body.data;
    expect(pv.data).toMatchObject({ reason: 'Family moving to Pune', leavingDate: '15/02/2027', duesCleared: true });
    expect(await models.certificate.countDocuments({})).toBe(0);
    expect((await read(s)).status).toBe('enrolled');

    expect((await o.post(`/api/sis/students/${s._id}/leaving`).send({ ...body, kind: '' })).status).toBe(400);
    const done = await o.post(`/api/sis/students/${s._id}/leaving`).send(body);
    expect(done.status).toBe(201);
    expect(done.body.data.tc.number).toMatch(/^TC\/.*\/0001$/);
    expect(done.body.data.character.type).toBe('character');
    const after = await read(s);
    expect(after.status).toBe('transferred');
    expect(after.leftDate.toISOString().slice(0, 10)).toBe('2027-02-15');
    expect((await o.post(`/api/sis/students/${s._id}/leaving`).send(body)).body.code).toBe('ALREADY_LEFT');
  });

  it('waits for the fees, tells the accountant, and lets the admin allow it with a reason', async () => {
    const s = await student('Kabir', '12');
    await owe(s);
    await models.libraryLoan.create({ ...t, bookId: new mongoose.Types.ObjectId(), copyId: new mongoose.Types.ObjectId(), accession: 'B1', studentId: s._id, dueAt: new Date(), issuedBy: u.office.user._id });
    expect((await as('office').get(`/api/sis/students/${s._id}/leaving`)).body.data).toMatchObject({ due: 1500000, booksOut: 1, suggested: 'alumni' });
    const alumni = { ...body, kind: 'alumni', character: false };
    expect((await as('office').post(`/api/sis/students/${s._id}/leaving`).send({ ...alumni, overrideReason: 'please' })).body.code).toBe('DUES_PENDING');
    expect((await as('office').post(`/api/sis/students/${s._id}/leaving/preview`).send(alumni)).body.data.data.duesCleared).toBe(false);

    u.accountant = await makeUser('accountant', 'accountant');
    expect((await as('office').post(`/api/sis/students/${s._id}/leaving/ask-accountant`)).body.data.told).toBe(1);
    const note = await models.notification.findOne({ user: u.accountant.user._id }).lean();
    expect(note).toMatchObject({ title: 'Kabir is leaving, fees due', link: '/fees' });

    expect((await as('admin').post(`/api/sis/students/${s._id}/leaving`).send({ ...alumni, overrideReason: 'Paying by instalments' })).status).toBe(201);
    expect((await read(s)).status).toBe('alumni');
  });

  it('names the class the student really studied in when they go right after year end', async () => {
    await classes(YEAR, [['6', 'A']]);
    await classes(NEXT, [['6', 'A'], ['7', 'A']]);
    const s = await student('Asha', '6');
    await confirm(await detail('6-A'));
    const pv = async (leavingDate) => (await as('office').post(`/api/sis/students/${s._id}/leaving/preview`).send({ ...body, leavingDate })).body.data.data;
    expect(await pv('2027-03-31')).toMatchObject({ classLevel: '6', classWords: 'Sixth', qualifiedForPromotion: 'Yes, to class 7' });
    expect(await pv('2027-09-01')).toMatchObject({ classLevel: '7' });
  });
});
