// Government returns: school profile, UDISE+ export with gaps listed, CBSE registration/LOC, APAAR tracking.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@sisgovt.example.com';

let app;
let User;
let models;
let rootA;
const u = {};

const as = (token) => {
  const wrap = (m) => (p) => request(app)[m](p).set('Host', HOST).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), put: wrap('put') };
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
  for (const m of ['studentRecord', 'guardian', 'guardianLink', 'consentRecord', 'schoolProfile', 'dailyAttendance']) models[m] = require(`../../../models/sis/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@sisgovt\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ allowConsentPurge: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.teacher = await makeUser('teacher', 'teacher');
});

// Leave no staff behind: other suites list every teacher in the school.
afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sisgovt\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });

async function family(student, mother = 'Meena Rao', father = 'Ravi Rao') {
  const m = await models.guardian.create({ ...t(), firstName: mother, phone: '9876543210' });
  await models.guardianLink.create({ ...t(), studentId: student._id, guardianId: m._id, relationship: 'mother', isPrimary: true });
  if (father) {
    const f = await models.guardian.create({ ...t(), firstName: father });
    await models.guardianLink.create({ ...t(), studentId: student._id, guardianId: f._id, relationship: 'father' });
  }
}

describe('Government returns', () => {
  it('keeps a school profile and lists what UDISE+ still needs', async () => {
    const o = as(u.office.token);
    expect((await o.put('/api/sis/school-profile').send({ udiseCode: '123' })).status).toBe(400);
    expect((await o.put('/api/sis/school-profile').send({ name: 'Sunrise School', udiseCode: '29200100101', affiliationNumber: '830001', schoolCode: '45001' })).status).toBe(200);
    expect((await as(u.teacher.token).get('/api/sis/school-profile')).status).toBe(403);

    const full = await models.studentRecord.create({
      ...t(), admissionNumber: 'A-1', firstName: 'Asha', lastName: 'Rao', gender: 'female', socialCategory: 'obc', dateOfBirth: new Date('2015-06-01'), admissionDate: new Date('2021-04-05'),
      classLevel: '5', section: 'A', rollNumber: '1', address: { pincode: '560001', city: 'Bengaluru' }, govt: { motherTongue: 'Kannada', cwsn: true, disabilityType: 'Low vision' }, ids: { pen: '12345678' },
    });
    await family(full);
    await models.studentRecord.create({ ...t(), admissionNumber: 'A-2', firstName: 'Bilal', classLevel: '5', section: 'A', rollNumber: '2' });
    // Last year's register counts towards "days attended".
    const y = new Date().getUTCMonth() >= 3 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1;
    await models.dailyAttendance.create({ ...t(), classGroupId: new mongoose.Types.ObjectId(), academicYear: 'last', date: new Date(Date.UTC(y - 1, 6, 1)), period: -1, markedBy: u.office.user._id, entries: [{ studentId: full._id, status: 'present' }] });
    await models.dailyAttendance.create({ ...t(), classGroupId: new mongoose.Types.ObjectId(), academicYear: 'last', date: new Date(Date.UTC(y - 1, 6, 2)), period: -1, markedBy: u.office.user._id, entries: [{ studentId: full._id, status: 'half_day' }] });

    const r = (await o.get('/api/sis/govt/udise')).body.data;
    expect(r.school.udiseCode).toBe('29200100101');
    expect(r.complete).toBe(1);
    const asha = r.rows.find((x) => x.name === 'Asha Rao');
    const col = (n) => asha.values[r.columns.indexOf(n)];
    expect(asha.missing).toEqual([]);
    expect(col('Student name')).toBe('ASHA RAO');
    expect(col('Date of birth')).toBe('01/06/2015');
    expect(col('Mother’s name')).toBe('Meena Rao');
    expect(col('Social category')).toBe('OBC');
    expect(col('Impairment')).toBe('Low vision');
    expect(col('Mobile')).toBe('9876543210');
    expect(col('Days attended last year')).toBe(1.5);
    expect(r.rows.find((x) => x.name === 'Bilal').missing).toEqual(expect.arrayContaining(['Date of birth', 'Gender', 'Mother’s name', 'Mother tongue']));
    expect(r.enrolment).toEqual([expect.objectContaining({ classLevel: '5', total: 2, cwsn: 1, gender: expect.objectContaining({ female: 1, undisclosed: 1 }) })]);
  });

  it('builds CBSE registration and LOC lists and checks each candidate', async () => {
    const o = as(u.office.token);
    const subjects = ['184', '085', '041', '086', '087'].map((code) => ({ code, name: code }));
    const ok = await models.studentRecord.create({ ...t(), admissionNumber: 'C-1', firstName: 'Kiran', gender: 'male', socialCategory: 'general', dateOfBirth: new Date('2011-01-09'), classLevel: '9', section: 'B', govt: { boardSubjects: subjects }, ids: { apaarId: '123456789012', apaarStatus: 'linked' } });
    await family(ok);
    const gap = await models.studentRecord.create({ ...t(), admissionNumber: 'C-2', firstName: 'Lata', gender: 'female', socialCategory: 'sc', dateOfBirth: new Date('2011-02-02'), classLevel: '9', section: 'B', govt: { boardSubjects: subjects.slice(0, 3) } });
    await family(gap, 'Uma', null);
    await models.studentRecord.create({ ...t(), admissionNumber: 'C-3', firstName: 'Tenth', classLevel: '10', section: 'A' });

    const reg = (await o.get('/api/sis/govt/cbse?type=registration')).body.data;
    expect(reg.rows.map((r) => r.name)).toEqual(['Kiran', 'Lata']);
    expect(reg.complete).toBe(1);
    const k = reg.rows[0];
    expect(k.values.slice(4, 14)).toEqual(['KIRAN', 'MEENA RAO', 'RAVI RAO', 'M', '09/01/2011', 'GEN', 'N', 'N', '123456789012', '']);
    expect(k.values.slice(14, 19)).toEqual(['184', '085', '041', '086', '087']);
    expect(reg.rows[1].missing).toEqual(['Father’s or guardian’s name', 'Subjects (3 of 5)']);
    expect(reg.rows[1].warnings).toEqual(['No APAAR ID']);

    const loc = (await o.get('/api/sis/govt/cbse?type=loc')).body.data;
    expect(loc.rows.map((r) => r.name)).toEqual(['Tenth']);
    expect(loc.rows[0].missing).toContain('Registration number');
    expect((await o.get('/api/sis/govt/cbse?type=bogus')).status).toBe(400);
  });

  it('tracks APAAR, needs consent before requesting, and records refusals and NOGEN', async () => {
    const o = as(u.office.token);
    const a = await models.studentRecord.create({ ...t(), admissionNumber: 'P-1', firstName: 'Anu', classLevel: '3', section: 'A', ids: { pen: '99887766' } });
    const b = await models.studentRecord.create({ ...t(), admissionNumber: 'P-2', firstName: 'Bina', classLevel: '3', section: 'A' });

    expect((await o.put(`/api/sis/govt/apaar/${a._id}`).send({ status: 'pending' })).body.code).toBe('CONSENT_NEEDED');
    await models.consentRecord.create({ ...t(), studentId: a._id, purpose: 'apaar_id', decision: 'granted', recordedBy: u.office.user._id });
    expect((await o.put(`/api/sis/govt/apaar/${a._id}`).send({ status: 'pending' })).body.data).toMatchObject({ status: 'pending', consent: 'granted' });
    expect((await o.put(`/api/sis/govt/apaar/${a._id}`).send({ status: 'linked', apaarId: '1234' })).status).toBe(400);
    expect((await o.put(`/api/sis/govt/apaar/${b._id}`).send({ status: 'refused' })).status).toBe(400);
    expect((await o.put(`/api/sis/govt/apaar/${b._id}`).send({ status: 'refused', note: 'Parent declined in writing' })).status).toBe(200);

    // Bulk update from the portal download, by PEN or admission number.
    const imp = (await o.post('/api/sis/govt/apaar/import').send({ rows: [{ pen: '99887766', apaarId: '1111 2222 3333' }, { admissionNumber: 'P-2', status: 'nogen', note: 'Name mismatch with Aadhaar' }, { admissionNumber: 'NOPE', apaarId: '1' }] })).body.data;
    expect(imp.updated).toBe(2);
    expect(imp.errors).toEqual([{ row: 3, message: 'No student with that admission number or PEN' }]);
    // The same ID cannot go on two students.
    expect((await o.put(`/api/sis/govt/apaar/${b._id}`).send({ status: 'linked', apaarId: '111122223333' })).body.code).toBe('DUPLICATE_APAAR');

    const list = (await o.get('/api/sis/govt/apaar')).body.data;
    expect(list.counts).toMatchObject({ linked: 1, nogen: 1, pending: 0 });
    expect(list.rows.find((r) => r.name === 'Bina')).toMatchObject({ status: 'nogen', note: 'Name mismatch with Aadhaar' });
    expect((await o.get('/api/sis/govt/apaar?status=linked')).body.data.rows.map((r) => r.apaarId)).toEqual(['111122223333']);
  });

  it('never reads or changes another school’s students', async () => {
    const o = as(u.office.token);
    const other = new mongoose.Types.ObjectId();
    const foreign = await models.studentRecord.create({ rootAccountId: other, accountId: other, admissionNumber: 'X', firstName: 'Foreign', classLevel: '9', section: 'A', ids: { pen: '55555555' } });
    expect((await o.get('/api/sis/govt/udise')).body.data.rows).toHaveLength(0);
    expect((await o.get('/api/sis/govt/cbse')).body.data.rows).toHaveLength(0);
    expect((await o.put(`/api/sis/govt/apaar/${foreign._id}`).send({ status: 'nogen', note: 'x' })).status).toBe(404);
    expect((await o.post('/api/sis/govt/apaar/import').send({ rows: [{ pen: '55555555', apaarId: '123456789012' }] })).body.data.updated).toBe(0);
    const after = await models.studentRecord.findById(foreign._id).setOptions({ skipTenantScope: true }).lean();
    expect(after.ids.apaarStatus).toBe('not_started');
  });
});
