// Office sections a school switches on or off: saved in the academic settings, cleaned, and kept to office staff.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

jest.mock('../../../utils/emailService', () => ({ sendEmail: jest.fn().mockResolvedValue({ success: true }) }));

const PW = 'Password1!';
const HOST = 'localhost';
const DOMAIN = '@officemodules.example.com';

let app;
let User;
let rootA;
const u = {};

const as = (token) => ({
  get: (p) => request(app).get(p).set('Host', HOST).set('Authorization', `Bearer ${token}`),
  patch: (p) => request(app).patch(p).set('Host', HOST).set('Authorization', `Bearer ${token}`),
});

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
});

beforeEach(async () => {
  clearTenantCache();
  await User.deleteMany({ email: /@officemodules\.example\.com$/i });
  rootA = await ensureDefaultRootAccount();
  u.admin = await makeUser('admin', 'admin');
  u.teacher = await makeUser('teacher', 'teacher');
});

afterAll(async () => {
  clearTenantCache();
  if (mongoose.connection.readyState === 1) await User.deleteMany({ email: /@officemodules\.example\.com$/i });
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

describe('Office sections', () => {
  it('saves the switched-on sections, dropping unknown and repeated ones', async () => {
    const res = await as(u.admin.token).patch('/api/academic/settings').send({ officeModules: ['hostel', 'library', 'hostel', 'rocket'] });
    expect(res.status).toBe(200);
    expect(res.body.data.officeModules).toEqual(['hostel', 'library']);
    const read = await as(u.admin.token).get('/api/academic/settings');
    expect(read.body.data.officeModules).toEqual(['hostel', 'library']);
    // Switching everything off is kept as an empty list, not reset to the defaults.
    const off = await as(u.admin.token).patch('/api/academic/settings').send({ officeModules: [] });
    expect(off.body.data.officeModules).toEqual([]);
  });

  it('refuses a value that is not a list', async () => {
    const res = await as(u.admin.token).patch('/api/academic/settings').send({ officeModules: 'hostel' });
    expect(res.status).toBe(400);
  });

  it('does not let a teacher change them', async () => {
    const res = await as(u.teacher.token).patch('/api/academic/settings').send({ officeModules: ['hostel'] });
    expect(res.status).toBe(403);
  });
});
