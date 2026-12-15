// Moving from Fedena or Entab (student and opening-dues imports) and outgoing webhooks.
const request = require('supertest');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@sismigrate.example.com';

let app;
let User;
let models;
let rootA;
let hooks;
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

const MODELS = ['studentRecord', 'guardian', 'guardianLink', 'feeDemand', 'feeHead', 'feePayment', 'webhookEndpoint', 'webhookDelivery', 'sisCounter'];

beforeAll(async () => {
  await waitForMongoConnection();
  app = require('../../../server');
  User = require('../../../models/user.model');
  hooks = require('../../../services/sis/webhooks.service');
  models = {};
  for (const m of MODELS) models[m] = require(`../../../models/sis/${m}.model`);
  await Promise.all(Object.values(models).map((m) => m.init()));
});

beforeEach(async () => {
  clearTenantCache();
  await Promise.all([User.deleteMany({ email: /@sismigrate\.example\.com$/i }), ...Object.values(models).map((m) => m.deleteMany({}).setOptions({ skipTenantScope: true }))]);
  rootA = await ensureDefaultRootAccount();
  u.office = await makeUser('office', 'registrar');
  u.admin = await makeUser('admin', 'admin');
  u.accountant = await makeUser('accounts', 'accountant');
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@sismigrate\.example\.com$/i });
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

const t = () => ({ rootAccountId: rootA._id, accountId: rootA._id });
const wait = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 25));
  }
};

describe('Importing from other school systems', () => {
  it('reads a Fedena export with a combined batch column', async () => {
    const csv = ['Admission no,First name,Last name,Batch,Date of birth,Gender,Guardian name,Guardian relation,Guardian mobile phone', 'F-1,Asha,Rao,Grade 6 - A,14-Aug-2014,Female,Meena Rao,Mother,9811111111', 'F-2,Ravi,Kumar,Class VII B,2013-05-02,Male,,,'].join('\n');
    const off = as(u.office.token);
    const pre = await off.post('/api/sis/students/import').send({ csvText: csv, source: 'fedena' });
    expect(pre.status).toBe(200);
    expect(pre.body.data.summary).toMatchObject({ create: 2, errors: 0, guardians: 1 });
    expect(pre.body.data.columns.leftOut).toEqual([]);
    const done = await off.post('/api/sis/students/import').send({ csvText: csv, source: 'fedena', dryRun: false });
    expect(done.body.data.results).toMatchObject({ created: 2, guardiansLinked: 1 });
    const asha = await models.studentRecord.findOne({ rootAccountId: rootA._id, admissionNumber: 'F-1' }).lean();
    expect(asha).toMatchObject({ classLevel: '6', section: 'A', gender: 'female' });
    expect(asha.dateOfBirth.toISOString().slice(0, 10)).toBe('2014-08-14');
    expect(await models.studentRecord.findOne({ rootAccountId: rootA._id, admissionNumber: 'F-2' }).lean()).toMatchObject({ classLevel: '7', section: 'B' });
  });

  it('reads an Entab export with one name cell and father and mother columns, and honours a mapping', async () => {
    const csv = ['Adm No,Student Name,Class,Section,DOB,Father Name,Father Mobile,Mother Name,Mother Mobile,Bus Stop', 'E-1,Asha Kumari Rao,VI,a,05-Sep-2014,Ravi Rao,9822222222,Meena Rao,9833333333,MG Road'].join('\n');
    const off = as(u.office.token);
    const pre = await off.post('/api/sis/students/import').send({ csvText: csv, source: 'entab', mapping: { house: 'Bus Stop' } });
    expect(pre.body.data.summary).toMatchObject({ create: 1, errors: 0, guardians: 2 });
    await off.post('/api/sis/students/import').send({ csvText: csv, source: 'entab', mapping: { house: 'Bus Stop' }, dryRun: false });
    const s = await models.studentRecord.findOne({ rootAccountId: rootA._id, admissionNumber: 'E-1' }).lean();
    expect(s).toMatchObject({ firstName: 'Asha', middleName: 'Kumari', lastName: 'Rao', classLevel: '6', section: 'A', house: 'MG Road' });
    const links = await models.guardianLink.find({ rootAccountId: rootA._id, studentId: s._id }).lean();
    expect(links.map((l) => l.relationship).sort()).toEqual(['father', 'mother']);
    expect((await off.post('/api/sis/students/import').send({ csvText: csv, source: 'tally' })).status).toBe(400);
  });

  it('imports opening fee balances once, for the accountant only', async () => {
    await models.studentRecord.create({ ...t(), admissionNumber: 'S-1', firstName: 'Asha' });
    const csv = 'Admission No,Particulars,Balance,Due Date\nS-1,Term 1 tuition,"₹12,500.50",30/06/2026\nS-9,Term 1,100,\nS-1,Bus,abc,';
    expect((await as(u.office.token).post('/api/fees/opening-dues/import').send({ csvText: csv })).status).toBe(403);
    const acc = as(u.accountant.token);
    const pre = await acc.post('/api/fees/opening-dues/import').send({ csvText: csv });
    expect(pre.status).toBe(200);
    expect(pre.body.data.summary).toMatchObject({ rows: 3, create: 1, errors: 2, total: 1250050 });
    const done = await acc.post('/api/fees/opening-dues/import').send({ csvText: csv, dryRun: false });
    expect(done.body.data.summary.create).toBe(1);
    const d = await models.feeDemand.findOne({ rootAccountId: rootA._id }).lean();
    expect(d).toMatchObject({ label: 'Term 1 tuition', total: 1250050, status: 'open', academicYear: '2026-27' });
    const again = await acc.post('/api/fees/opening-dues/import').send({ csvText: csv, dryRun: false });
    expect(again.body.data.summary).toMatchObject({ create: 0, skip: 1 });
    expect(await models.feeDemand.countDocuments({ rootAccountId: rootA._id })).toBe(1);
  });
});

describe('Webhooks', () => {
  let sent;
  let restore;
  beforeEach(() => {
    sent = [];
    restore = hooks.setTransport(async (url, init) => {
      sent.push({ url, ...init });
      return { status: url.includes('fail') ? 500 : 200 };
    });
  });
  afterEach(() => hooks.setTransport(restore));

  it('only the admin manages them, and private or plain-http addresses are refused', async () => {
    expect((await as(u.office.token).get('/api/sis/webhooks')).status).toBe(403);
    const ad = as(u.admin.token);
    for (const url of ['http://example.com/hook', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://localhost/x', 'https://[::1]/x', 'https://user:pw@example.com/x', 'https://example.com:8443/x']) {
      expect((await ad.post('/api/sis/webhooks').send({ url, events: ['student.created'] })).status).toBe(400);
    }
    expect((await ad.post('/api/sis/webhooks').send({ url: 'https://93.184.216.34/hook', events: ['nope'] })).status).toBe(400);
    expect(hooks.privateIp('169.254.169.254')).toBe(true);
    expect(hooks.privateIp('::ffff:192.168.1.1')).toBe(true);
    expect(hooks.privateIp('93.184.216.34')).toBe(false);
  });

  it('signs and sends a payment event, retries a failing address, and hides the secret after creation', async () => {
    const ad = as(u.admin.token);
    const made = await ad.post('/api/sis/webhooks').send({ url: 'https://93.184.216.34/hook', events: ['fee.payment_received', 'student.created'] });
    expect(made.status).toBe(201);
    const secret = made.body.data.secret;
    expect(secret).toMatch(/^whsec_/);
    expect((await ad.get('/api/sis/webhooks')).body.data[0].secret).toBeUndefined();
    await ad.post('/api/sis/webhooks').send({ url: 'https://93.184.216.35/fail', events: ['student.created'] });

    const s = await as(u.office.token).post('/api/sis/students').send({ admissionNumber: 'W-1', firstName: 'Asha', classLevel: '6', contact: { phone: '9811111111' } });
    expect(s.status).toBe(201);
    await wait(async () => (await models.webhookDelivery.countDocuments({ rootAccountId: rootA._id, attempts: { $gte: 1 } })) >= 2);
    const ok = sent.find((x) => x.url === 'https://93.184.216.34/hook');
    const body = JSON.parse(ok.body);
    expect(body).toMatchObject({ event: 'student.created', data: { admissionNumber: 'W-1', classLevel: '6' } });
    expect(ok.body).not.toContain('9811111111');
    const [tPart, vPart] = ok.headers['X-MySl8te-Signature'].split(',');
    const ts = tPart.slice(2);
    expect(vPart.slice(3)).toBe(crypto.createHmac('sha256', secret).update(`${ts}.${ok.body}`).digest('hex'));

    const failing = await models.webhookDelivery.findOne({ rootAccountId: rootA._id, status: 'pending' }).lean();
    expect(failing).toMatchObject({ attempts: 1, responseStatus: 500 });
    await models.webhookDelivery.updateOne({ _id: failing._id }, { $set: { nextAttemptAt: new Date(Date.now() - 1000) } }).setOptions({ skipTenantScope: true });
    const r = await hooks.retryDue();
    expect(r.tried).toBe(1);
    expect((await models.webhookDelivery.findById(failing._id).setOptions({ skipTenantScope: true }).lean()).attempts).toBe(2);

    const test = await ad.post(`/api/sis/webhooks/${made.body.data._id}/test`);
    expect(test.body.data).toMatchObject({ ok: true, status: 200 });
    const rotated = await ad.post(`/api/sis/webhooks/${made.body.data._id}/secret`);
    expect(rotated.body.data.secret).not.toBe(secret);
    expect((await ad.delete(`/api/sis/webhooks/${made.body.data._id}`)).status).toBe(200);
  });
});

describe('OneRoster export', () => {
  it('exports classes, subjects, students and teachers as OneRoster 1.2 CSV, admin only, no contact details unless asked', async () => {
    const JSZip = require('jszip');
    const ClassGroup = require('../../../models/sis/classGroup.model');
    const ClassSubject = require('../../../models/sis/classSubject.model');
    await ClassGroup.deleteMany({}).setOptions({ skipTenantScope: true });
    await ClassSubject.deleteMany({}).setOptions({ skipTenantScope: true });
    const teacher = await makeUser('teacher', 'teacher');
    const cls = await ClassGroup.create({ ...t(), academicYear: '2026-27', classLevel: '6', section: 'A', classTeacherId: teacher.user._id });
    await ClassGroup.create({ ...t(), academicYear: '2026-27', classLevel: 'UKG', section: '' });
    await ClassSubject.create({ ...t(), classGroupId: cls._id, subject: 'Maths', code: 'MAT', teacherId: teacher.user._id });
    const s = await models.studentRecord.create({ ...t(), admissionNumber: 'S-1', firstName: 'Asha', lastName: 'Rao', classLevel: '6', section: 'A', contact: { email: 'asha@x.in' }, ids: { aadhaarLast4: '1234' } });
    const g = await models.guardian.create({ ...t(), firstName: 'Meena', phone: '9811111111' });
    await models.guardianLink.create({ ...t(), studentId: s._id, guardianId: g._id, relationship: 'mother' });

    expect((await as(u.office.token).get('/api/sis/oneroster.zip')).status).toBe(403);
    const res = await as(u.admin.token).get('/api/sis/oneroster.zip').buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    const zip = await JSZip.loadAsync(res.body);
    const read = (n) => zip.file(n).async('string');
    expect(Object.keys(zip.files).sort()).toEqual(['academicSessions.csv', 'classes.csv', 'courses.csv', 'enrollments.csv', 'manifest.csv', 'orgs.csv', 'roles.csv', 'users.csv']);
    expect(await read('manifest.csv')).toContain('oneroster.version,1.2');
    expect(await read('academicSessions.csv')).toContain('2026-27,schoolYear,2026-04-01,2027-03-31,,2027');
    const classes = await read('classes.csv');
    expect(classes).toContain('Class 6-A,06,');
    expect(classes).toContain('Maths (6-A),06,');
    expect(classes).toContain('Class UKG,KG,');
    const users = await read('users.csv');
    expect(users.split('\r\n')[0]).toMatch(/^sourcedId,status,dateLastModified,enabledUser,username,userIds,givenName,familyName/);
    expect(users).toContain(',S-1,,Asha,Rao,');
    expect(users).not.toContain('asha@x.in');
    expect(users).not.toContain('Meena');
    expect(users).not.toContain('1234');
    const enr = (await read('enrollments.csv')).trim().split('\r\n');
    expect(enr).toHaveLength(1 + 4); // student and teacher in homeroom and in Maths
    const withAll = await as(u.admin.token).get('/api/sis/oneroster.zip?guardians=1&contact=1').buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    const u2 = await (await JSZip.loadAsync(withAll.body)).file('users.csv').async('string');
    expect(u2).toContain('asha@x.in');
    expect(u2).toContain('Meena');
    expect(await (await JSZip.loadAsync(withAll.body)).file('roles.csv').async('string')).toContain(',parent,');
  });
});
