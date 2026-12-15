// Campus: hostel beds and out-passes, library issue/return/fines, stores stock, assets and purchase requests.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@siscampus.example.com';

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
  for (const m of ['studentRecord', 'guardian', 'guardianLink', 'schoolProfile', 'sisCounter', 'hostel', 'hostelAllocation', 'hostelLeave', 'libraryBook', 'libraryLoan', 'inventoryItem', 'asset', 'purchaseRequest']) models[m] = require(`../../../models/sis/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@siscampus\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.teacher = await makeUser('teacher', 'teacher');
  u.other = await makeUser('other', 'teacher');
  u.parent = await makeUser('parent', 'parent');
  u.student = await makeUser('student', 'student');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@siscampus\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });


async function student(adm, first, over = {}, parent) {
  const s = await models.studentRecord.create({ ...t(), admissionNumber: adm, firstName: first, lastName: 'Rao', classLevel: '9', section: 'A', gender: 'female', ...over });
  if (parent) {
    const g = await models.guardian.create({ ...t(), firstName: 'Meena', userId: parent.user._id });
    await models.guardianLink.create({ ...t(), studentId: s._id, guardianId: g._id, relationship: 'mother' });
  }
  return s;
}

describe('Hostel', () => {
  it('gives beds with gender and bed checks, runs out-passes with parents told, and lets the admin name wardens', async () => {
    const s1 = await student('S-1', 'Asha', {}, u.parent);
    const boy = await student('S-2', 'Ravi', { gender: 'male' });
    const w = as(u.other.token);
    expect((await w.get('/api/sis/hostels')).status).toBe(403);
    await as(u.admin.token).put('/api/sis/welfare/staff').send({ wardenIds: [String(u.other.user._id)] });
    const h = (await w.post('/api/sis/hostels').send({ name: 'Girls Block', gender: 'girls', rooms: [{ number: '101', beds: 2 }], menu: [{ day: 1, meal: 'lunch', items: 'Rice, dal' }] })).body.data;
    const room = h.rooms[0]._id;
    expect((await w.post('/api/sis/hostel/beds').send({ studentId: String(boy._id), hostelId: h._id, roomId: room, bed: 1 })).body.code).toBe('WRONG_HOSTEL');
    expect((await w.post('/api/sis/hostel/beds').send({ studentId: String(s1._id), hostelId: h._id, roomId: room, bed: 3 })).body.code).toBe('NO_BED');
    expect((await w.post('/api/sis/hostel/beds').send({ studentId: String(s1._id), hostelId: h._id, roomId: room, bed: 1 })).status).toBe(201);
    const s3 = await student('S-3', 'Zoya');
    expect((await w.post('/api/sis/hostel/beds').send({ studentId: String(s3._id), hostelId: h._id, roomId: room, bed: 1 })).body.code).toBe('BED_TAKEN');
    expect((await w.patch(`/api/sis/hostels/${h._id}`).send({ rooms: [{ _id: room, number: '101', beds: 0 }] })).status).toBe(400);
    expect((await w.patch(`/api/sis/hostels/${h._id}`).send({ rooms: [] })).body.code).toBe('ROOM_IN_USE');
    const rooms = (await w.get(`/api/sis/hostels/${h._id}/rooms`)).body.data.rooms;
    expect(rooms[0].beds[0].student.firstName).toBe('Asha');
    expect((await w.get('/api/sis/hostels')).body.data[0]).toMatchObject({ beds: 2, occupied: 1 });

    // A parent asks for an out-pass; the warden approves, signs out and signs back in.
    const p = as(u.parent.token);
    const from = new Date(Date.now() + 86400000).toISOString();
    const to = new Date(Date.now() + 3 * 86400000).toISOString();
    const lv = await p.post(`/api/parent/children/${s1._id}/out-pass`).send({ from, to, reason: 'Cousin’s wedding' });
    expect(lv.status).toBe(201);
    expect(lv.body.data).toMatchObject({ status: 'requested', requestedByParent: true });
    expect((await p.post(`/api/parent/children/${s3._id}/out-pass`).send({ from, to, reason: 'x' })).status).toBe(404);
    const id = lv.body.data._id;
    expect((await w.post(`/api/sis/hostel/out-passes/${id}`).send({ step: 'out' })).body.code).toBe('WRONG_STATUS');
    for (const step of ['approve', 'out']) expect((await w.post(`/api/sis/hostel/out-passes/${id}`).send({ step })).status).toBe(200);
    expect((await w.get(`/api/sis/hostels/${h._id}/rooms`)).body.data.rooms[0].beds[0].away).toBe(true);
    expect((await w.post(`/api/sis/hostel/out-passes/${id}`).send({ step: 'back' })).body.data.status).toBe('returned');
    const titles = (await mongoose.model('Notification').find({ user: u.parent.user._id }).setOptions({ skipTenantScope: true }).lean()).map((n) => n.title);
    expect(titles).toEqual(expect.arrayContaining(['Out-pass approved', 'Asha has left the hostel', 'Asha is back at the hostel']));
    const camp = (await p.get(`/api/parent/children/${s1._id}/campus`)).body.data;
    expect(camp.hostel).toMatchObject({ name: 'Girls Block', room: '101', bed: 1 });
    expect(camp.hostel.leaves[0].status).toBe('returned');
    expect((await as(u.teacher.token).get('/api/sis/hostel/out-passes')).status).toBe(403);
  });
});

describe('Library', () => {
  it('issues by accession number with limits, blocks overdue borrowers, charges late and lost fines, and lets only the admin waive', async () => {
    const s1 = await student('S-1', 'Asha', { userId: u.student.user._id }, u.parent);
    const o = as(u.office.token);
    const book = (await o.post('/api/sis/library/books').send({ title: 'Wings of Fire', authors: 'A. P. J. Abdul Kalam', isbn: '9788173711466', price: 30000, addCopies: 3 })).body.data;
    expect(book).toMatchObject({ total: 3, available: 3 });
    const [c1, c2, c3] = book.copies.map((c) => c.accession);
    expect(c1).toMatch(/^ACC\d{5}$/);
    expect((await o.post('/api/sis/library/issue').send({ accession: 'NOPE', admissionNumber: 'S-1' })).body.code).toBe('NO_COPY');
    expect((await o.post('/api/sis/library/issue').send({ accession: c1, admissionNumber: 'S-1' })).status).toBe(201);
    expect((await o.post('/api/sis/library/issue').send({ accession: c1, admissionNumber: 'S-1' })).body.code).toBe('NOT_AVAILABLE');
    expect((await o.post('/api/sis/library/issue').send({ accession: c2, admissionNumber: 'S-1' })).status).toBe(201);
    expect((await o.post('/api/sis/library/issue').send({ accession: c3, admissionNumber: 'S-1' })).body.code).toBe('LOAN_LIMIT');

    // Make the first loan 3 days late: no more issues, renew refused, fine on return.
    await models.libraryLoan.updateOne({ accession: c1 }, { $set: { dueAt: new Date(Date.now() - 3 * 86400000 - 3600000) } }).setOptions({ skipTenantScope: true });
    const overdue = (await o.get('/api/sis/library/loans?view=overdue')).body.data;
    expect(overdue).toHaveLength(1);
    expect(overdue[0]).toMatchObject({ fineSoFar: 300, title: 'Wings of Fire' });
    const r = await o.post('/api/sis/library/return').send({ accession: c2 });
    expect(r.body.data.fine).toBe(0);
    expect((await o.post('/api/sis/library/issue').send({ accession: c3, admissionNumber: 'S-1' })).body.code).toBe('HAS_OVERDUE');
    const late = await o.post('/api/sis/library/return').send({ accession: c1 });
    expect(late.body.data.fine).toBe(300);
    expect((await o.post('/api/sis/library/issue').send({ accession: c3, admissionNumber: 'S-1' })).body.code).toBe('FINE_DUE');
    expect((await o.post(`/api/sis/library/loans/${late.body.data._id}/fine`).send({ waiveReason: 'First time' })).status).toBe(403);
    expect((await as(u.admin.token).post(`/api/sis/library/loans/${late.body.data._id}/fine`).send({ waiveReason: 'First time' })).status).toBe(200);
    const loan3 = await o.post('/api/sis/library/issue').send({ accession: c3, admissionNumber: 'S-1' });
    expect(loan3.status).toBe(201);

    // The student sees their loans and can renew; a teacher without the librarian duty cannot issue.
    const me = (await as(u.student.token).get('/api/sis/library/me')).body.data;
    expect(me.loans.find((l) => !l.returnedAt).title).toBe('Wings of Fire');
    expect((await as(u.student.token).post(`/api/sis/library/loans/${loan3.body.data._id}/renew`)).body.data.renewals).toBe(1);
    expect((await as(u.student.token).get('/api/sis/library/books?q=wings')).body.data[0]).toMatchObject({ available: 2, total: 3 });
    expect((await as(u.student.token).get('/api/sis/library/books?q=wings')).body.data[0].copies).toBeUndefined();
    expect((await as(u.teacher.token).post('/api/sis/library/issue').send({ accession: c2, admissionNumber: 'S-1' })).status).toBe(403);
    // Lost: fine is the late days plus the price.
    const lost = await o.post('/api/sis/library/return').send({ accession: c3, lost: true });
    expect(lost.body.data.fine).toBe(30000);
    expect((await o.get('/api/sis/library/books?q=wings')).body.data[0].copies.find((c) => c.accession === c3).status).toBe('lost');
    const pc = (await as(u.parent.token).get(`/api/parent/children/${s1._id}/campus`)).body.data;
    expect(pc.library[0]).toMatchObject({ title: 'Wings of Fire', fine: 30000 });
  });
});

describe('Stores', () => {
  it('tracks stock, tags assets, and runs purchase requests with only the admin approving', async () => {
    const o = as(u.office.token);
    const chalk = (await o.post('/api/sis/stores/items').send({ name: 'Chalk box', unit: 'box', reorderLevel: 5, openingStock: 10 })).body.data;
    expect(chalk.stock).toBe(10);
    expect((await o.post(`/api/sis/stores/items/${chalk._id}/move`).send({ qty: 20, kind: 'issued' })).body.code).toBe('NOT_ENOUGH');
    expect((await o.post(`/api/sis/stores/items/${chalk._id}/move`).send({ qty: 6, kind: 'issued', note: 'Class 9' })).body.data.stock).toBe(4);
    expect((await o.get('/api/sis/stores/items?low=1')).body.data.map((i) => i.name)).toEqual(['Chalk box']);
    expect((await o.get(`/api/sis/stores/items/${chalk._id}`)).body.data.moves[0]).toMatchObject({ qty: -6, kind: 'issued', byName: 'office T' });

    const a1 = (await o.post('/api/sis/stores/assets').send({ name: 'Projector', category: 'IT', cost: 4500000, location: 'Room 9A' })).body.data;
    const a2 = (await o.post('/api/sis/stores/assets').send({ name: 'Desk', cost: 300000 })).body.data;
    expect([a1.tag, a2.tag]).toEqual(['AST/0001', 'AST/0002']);
    await o.patch(`/api/sis/stores/assets/${a2._id}`).send({ status: 'disposed' });
    expect((await o.get('/api/sis/stores/assets')).body.data).toMatchObject({ count: 1, totalCost: 4500000 });
    expect((await as(u.teacher.token).get('/api/sis/stores/assets')).status).toBe(403);

    const tch = as(u.teacher.token);
    const pr = await tch.post('/api/sis/stores/requests').send({ title: 'Chalk for term 2', lines: [{ itemId: chalk._id, name: 'Chalk box', qty: 10, unitCost: 5000 }] });
    expect(pr.status).toBe(201);
    expect(pr.body.data).toMatchObject({ number: 'PR/0001', total: 50000, status: 'pending' });
    const id = pr.body.data._id;
    expect((await as(u.other.token).get('/api/sis/stores/requests')).body.data).toHaveLength(0);
    expect((await tch.get('/api/sis/stores/requests')).body.data).toHaveLength(1);
    expect((await o.post(`/api/sis/stores/requests/${id}`).send({ step: 'approve' })).status).toBe(403);
    expect((await o.post(`/api/sis/stores/requests/${id}`).send({ step: 'order' })).body.code).toBe('WRONG_STATUS');
    expect((await as(u.admin.token).post(`/api/sis/stores/requests/${id}`).send({ step: 'approve', note: 'OK' })).body.data.status).toBe('approved');
    await o.post(`/api/sis/stores/requests/${id}`).send({ step: 'order', vendor: 'City Stationers' });
    expect((await o.post(`/api/sis/stores/requests/${id}`).send({ step: 'receive' })).body.data.status).toBe('received');
    expect((await o.get('/api/sis/stores/items')).body.data[0].stock).toBe(14);
    expect((await o.post('/api/sis/stores/requests').send({ title: 'Empty', lines: [] })).status).toBe(400);
  });
});
