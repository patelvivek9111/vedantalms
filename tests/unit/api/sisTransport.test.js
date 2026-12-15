// Transport: routes, stops, seats, capacity, tracking link, proximity and boarding alerts, parent view.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@sistransport.example.com';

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
  for (const m of ['studentRecord', 'guardian', 'guardianLink', 'transportRoute', 'transportAllocation', 'busTrip']) models[m] = require(`../../../models/sis/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@sistransport\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.teacher = await makeUser('teacher', 'teacher');
  u.parent = await makeUser('parent', 'parent');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sistransport\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });


const Notification = () => mongoose.model('Notification');

async function student(adm, first, parent) {
  const s = await models.studentRecord.create({ ...t(), admissionNumber: adm, firstName: first, lastName: 'Rao', classLevel: '5', section: 'A' });
  if (parent) {
    const g = await models.guardian.create({ ...t(), firstName: 'Meena', userId: parent.user._id });
    await models.guardianLink.create({ ...t(), studentId: s._id, guardianId: g._id, relationship: 'mother' });
  }
  return s;
}

const SCHOOL = { lat: 12.9716, lng: 77.5946 };
const STOP_A = { name: 'MG Road', lat: 12.9756, lng: 77.6066, pickupTime: '07:30', dropTime: '15:10' };
const STOP_B = { name: 'Indiranagar', lat: 12.9784, lng: 77.6408, pickupTime: '07:15', dropTime: '15:30' };

describe('Transport', () => {
  it('runs routes and seats with a capacity check, and keeps it to the Office', async () => {
    const o = as(u.office.token);
    expect((await as(u.teacher.token).get('/api/sis/transport/routes')).status).toBe(403);
    expect((await as(u.parent.token).post('/api/sis/transport/routes').send({ name: 'R1' })).status).toBe(403);
    const r = await o.post('/api/sis/transport/routes').send({ name: 'Route 1', code: 'r1', vehicle: { number: 'ka01ab1234', capacity: 1, driverName: 'Suresh', driverPhone: '9811111111' }, stops: [STOP_A, STOP_B] });
    expect(r.status).toBe(201);
    const route = r.body.data;
    expect(route).toMatchObject({ code: 'R1', vehicle: { number: 'KA01AB1234', capacity: 1 } });
    expect(route.trackingToken.length).toBeGreaterThan(20);
    const [a, b] = route.stops;
    const s1 = await student('S-1', 'Asha', u.parent);
    const s2 = await student('S-2', 'Ravi');

    expect((await o.post('/api/sis/transport/seats').send({ studentId: String(s1._id), routeId: route._id, stopId: String(new mongoose.Types.ObjectId()) })).body.code).toBe('NO_STOP');
    expect((await o.post('/api/sis/transport/seats').send({ studentId: String(s1._id), routeId: route._id, stopId: a._id })).status).toBe(201);
    expect((await o.post('/api/sis/transport/seats').send({ studentId: String(s2._id), routeId: route._id, stopId: b._id })).body.code).toBe('BUS_FULL');
    // Moving a seated student to another stop on the same bus is fine even when full.
    expect((await o.post('/api/sis/transport/seats').send({ studentId: String(s1._id), routeId: route._id, stopId: b._id })).status).toBe(201);
    expect(await models.transportAllocation.countDocuments({ studentId: s1._id, active: true }).setOptions({ skipTenantScope: true })).toBe(1);

    const roster = (await o.get(`/api/sis/transport/routes/${route._id}/roster`)).body.data;
    expect(roster.stops.find((s) => s.name === 'Indiranagar').students[0].student.firstName).toBe('Asha');
    expect((await o.get('/api/sis/transport/unseated')).body.data.map((s) => s.firstName)).toEqual(['Ravi']);

    // Cannot remove a stop that still has students, or shrink below the seats in use.
    expect((await o.patch(`/api/sis/transport/routes/${route._id}`).send({ stops: [a] })).body.code).toBe('STOP_IN_USE');
    expect((await o.patch(`/api/sis/transport/routes/${route._id}`).send({ vehicle: { capacity: 30 } })).body.data.vehicle).toMatchObject({ capacity: 30, driverName: 'Suresh' });
    const list = (await o.get('/api/sis/transport/routes')).body.data;
    expect(list[0]).toMatchObject({ seats: 1, live: false, trip: null });
  });

  it('tracks a trip from the tracking link, alerts parents near their stop once, and tells them when the child boards', async () => {
    const o = as(u.office.token);
    const route = (await o.post('/api/sis/transport/routes').send({ name: 'Route 2', vehicle: { number: 'KA02', capacity: 40 }, stops: [STOP_A, STOP_B] })).body.data;
    const s1 = await student('S-1', 'Asha', u.parent);
    await o.post('/api/sis/transport/seats').send({ studentId: String(s1._id), routeId: route._id, stopId: route.stops[0]._id });
    const track = (p) => `/api/public/transport/track/${route.trackingToken}${p}`;

    expect((await request(app).get('/api/public/transport/track/not-a-real-token-at-all-1234')).status).toBe(404);
    const view = (await request(app).get(track(''))).body.data;
    expect(view.stops[0].students[0]).toMatchObject({ name: 'Asha R.', classLabel: '5-A' });
    expect(JSON.stringify(view)).not.toMatch(/S-1|Meena|9811/);

    expect((await request(app).post(track('/mark')).send({ studentId: String(s1._id), kind: 'boarded' })).body.code).toBe('NO_TRIP');
    expect((await request(app).post(track('/position')).send({ ...SCHOOL })).body.data).toMatchObject({ tracked: true, trip: false });
    expect((await request(app).post(track('/trip')).send({ direction: 'pickup' })).status).toBe(200);

    const before = await Notification().countDocuments({ user: u.parent.user._id }).setOptions({ skipTenantScope: true });
    // Far away: no alert. Then about 100 m from MG Road: one alert. Again: no repeat.
    expect((await request(app).post(track('/position')).send({ ...SCHOOL })).body.data.alerted).toBe(0);
    expect((await request(app).post(track('/position')).send({ lat: 12.9748, lng: 77.6058, speedKmh: 20 })).body.data.alerted).toBe(1);
    expect((await request(app).post(track('/position')).send({ lat: 12.9752, lng: 77.6062 })).body.data.alerted).toBe(0);
    expect((await request(app).post(track('/position')).send({ lat: 200, lng: 0 })).status).toBe(400);

    expect((await request(app).post(track('/mark')).send({ studentId: String(s1._id), kind: 'boarded' })).status).toBe(200);
    const other = await student('S-9', 'Zoya');
    expect((await request(app).post(track('/mark')).send({ studentId: String(other._id), kind: 'boarded' })).status).toBe(404);
    const after = await Notification().find({ user: u.parent.user._id }).setOptions({ skipTenantScope: true }).sort({ createdAt: 1 }).lean();
    expect(after.length - before).toBe(2);
    expect(after.map((n) => n.title)).toEqual(expect.arrayContaining(['Bus KA02 is nearly at MG Road', 'Asha boarded the bus']));

    // The parent sees the bus, distance to the stop, and today's boarding.
    const p = (await as(u.parent.token).get(`/api/parent/children/${s1._id}/transport`)).body.data;
    expect(p.stop).toMatchObject({ name: 'MG Road', pickupTime: '07:30' });
    expect(p.route.vehicle).toMatchObject({ number: 'KA02' });
    expect(p.trip.direction).toBe('pickup');
    expect(p.distanceMeters).toBeLessThan(200);
    expect(p.today[0]).toMatchObject({ kind: 'boarded', direction: 'pickup' });
    expect((await as(u.parent.token).get(`/api/parent/children/${other._id}/transport`)).status).toBe(404);

    // A new tracking link stops the old one working.
    const old = route.trackingToken;
    await o.post(`/api/sis/transport/routes/${route._id}/tracking-link`);
    expect((await request(app).get(`/api/public/transport/track/${old}`)).status).toBe(404);
  });

  it('measures distance correctly', () => {
    const { metres } = require('../../../services/sis/transport.service');
    expect(Math.round(metres(SCHOOL, STOP_A) / 100)).toBe(14);
  });
});
