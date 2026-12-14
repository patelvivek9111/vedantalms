// Six school roles: retired roles can't be given out, and Accountant / Parent accounts
// are limited to sign-in and notifications until their features ship.
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const roles = require('../../../utils/roles');

jest.mock('../../../utils/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const PW = 'Password1!';
const HOST = 'localhost';

describe('utils/roles', () => {
  it('has exactly six school roles', () => {
    expect([...roles.SCHOOL_ROLES].sort()).toEqual(
      ['accountant', 'admin', 'parent', 'registrar', 'student', 'teacher'].sort()
    );
  });

  it('maps every retired role to a school role', () => {
    for (const legacy of roles.LEGACY_ROLES) {
      expect(roles.SCHOOL_ROLES).toContain(roles.legacyRoleTarget(legacy));
    }
    expect(roles.roleLabel('registrar')).toBe('Office staff');
    expect(roles.roleLabel('department_admin')).toBe('School admin');
    expect(roles.isSchoolRole('platform_admin')).toBe(false);
  });

  it('only lets pre-release roles reach sign-in and notification routes', () => {
    expect(roles.isPathAllowedForPreReleaseRole('/api/auth/me')).toBe(true);
    expect(roles.isPathAllowedForPreReleaseRole('/api/notifications?limit=5')).toBe(true);
    expect(roles.isPathAllowedForPreReleaseRole('/api/authority')).toBe(false);
    expect(roles.isPathAllowedForPreReleaseRole('/api/courses')).toBe(false);
  });
});

describe('school roles through the API', () => {
  let app;
  let User;
  let AccountInvite;
  let rootA;
  let adminToken;

  const login = (email) => request(app).post('/api/auth/login').set('Host', HOST).send({ email, password: PW });
  const as = (token) => ({
    get: (p) => request(app).get(p).set('Host', HOST).set('Authorization', `Bearer ${token}`),
    post: (p) => request(app).post(p).set('Host', HOST).set('Authorization', `Bearer ${token}`),
    put: (p) => request(app).put(p).set('Host', HOST).set('Authorization', `Bearer ${token}`),
  });
  const createUser = (email, role) =>
    as(adminToken).post('/api/admin/users').send({ firstName: 'Role', lastName: 'Test', email, password: PW, role });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    AccountInvite = require('../../../models/accountInvite.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await Promise.all([User.deleteMany({ email: /@schoolroles\.example\.com$/i }), AccountInvite.deleteMany({})]);
    rootA = await ensureDefaultRootAccount();
    const admin = await User.create({
      firstName: 'Admin', lastName: 'Roles', email: 'admin@schoolroles.example.com', password: PW,
      role: 'admin', rootAccountId: rootA._id, accountId: rootA._id,
    });
    const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
    await ensureAccountMembership({ user: admin, rootAccountId: rootA._id, role: 'admin' });
    adminToken = (await login('admin@schoolroles.example.com')).body.token;
    expect(adminToken).toBeTruthy();
  });

  afterAll(async () => {
    clearTenantCache();
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });

  it('creates users in each of the six roles', async () => {
    for (const role of roles.SCHOOL_ROLES) {
      const res = await createUser(`new-${role}@schoolroles.example.com`, role);
      expect(res.status).toBe(201);
      expect(res.body.data.role).toBe(role);
    }
  });

  it('refuses to create a user in a retired role', async () => {
    for (const role of roles.LEGACY_ROLES) {
      const res = await createUser(`${role}@schoolroles.example.com`, role);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('ROLE_RETIRED');
    }
  });

  it('refuses to invite into a retired role', async () => {
    const res = await as(adminToken).post('/api/admin/invites').send({ email: 'ta@schoolroles.example.com', role: 'teaching_assistant' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ROLE_RETIRED');
  });

  it('keeps an existing retired role on edit, but will not move anyone into one', async () => {
    const ta = await User.create({
      firstName: 'Old', lastName: 'Ta', email: 'oldta@schoolroles.example.com', password: PW,
      role: 'teaching_assistant', rootAccountId: rootA._id, accountId: rootA._id,
    });
    const keep = await as(adminToken).put(`/api/admin/users/${ta._id}`).send({ firstName: 'Renamed', role: 'teaching_assistant' });
    expect(keep.status).toBe(200);
    expect((await User.findById(ta._id)).role).toBe('teaching_assistant');

    const teacher = (await createUser('teach@schoolroles.example.com', 'teacher')).body.data;
    const move = await as(adminToken).put(`/api/admin/users/${teacher._id}`).send({ role: 'department_admin' });
    expect(move.status).toBe(400);
    expect(move.body.code).toBe('ROLE_RETIRED');
    expect((await User.findById(teacher._id)).role).toBe('teacher');
  });

  it('limits Accountant and Parent accounts to sign-in and notifications', async () => {
    for (const role of roles.PRE_RELEASE_ROLES) {
      const email = `pre-${role}@schoolroles.example.com`;
      expect((await createUser(email, role)).status).toBe(201);
      const token = (await login(email)).body.token;
      expect(token).toBeTruthy();

      const me = await as(token).get('/api/auth/me');
      expect(me.status).toBe(200);

      for (const path of ['/api/courses', '/api/users/search?q=a', '/api/registrar/holds', '/api/inbox/conversations']) {
        const res = await as(token).get(path);
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('ROLE_NOT_AVAILABLE_YET');
      }
    }
  });
});
