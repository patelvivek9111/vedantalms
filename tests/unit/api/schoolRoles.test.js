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

  it('keeps the old limits for accounts moved off a retired role', () => {
    expect(roles.permissionRole({ role: 'teacher', duties: ['assistant'] })).toBe('teaching_assistant');
    expect(roles.permissionRole({ role: 'teacher', duties: ['class_teacher'] })).toBe('teacher');
    expect(roles.permissionRole({ role: 'registrar', branchAccountId: 'b1' })).toBe('department_admin');
    expect(roles.permissionRole({ role: 'registrar' })).toBe('registrar');
    expect(roles.permissionRole({ role: 'admin', duties: ['assistant'] })).toBe('admin');
    expect(roles.isFullTeacher({ role: 'teacher', duties: ['assistant'] })).toBe(false);
    expect(roles.isFullOffice({ role: 'registrar', branchAccountId: 'b1' })).toBe(false);
  });

  it('only lets pre-release roles reach sign-in and notification routes', () => {
    expect(roles.isPathAllowedForPreReleaseRole('/api/auth/me')).toBe(true);
    expect(roles.isPathAllowedForPreReleaseRole('/api/notifications?limit=5')).toBe(true);
    expect(roles.isPathAllowedForPreReleaseRole('/api/authority')).toBe(false);
    expect(roles.isPathAllowedForPreReleaseRole('/api/courses')).toBe(false);
    expect(roles.isPathAllowedForPreReleaseRole('/api/parent/children', 'parent')).toBe(true);
    expect(roles.isPathAllowedForPreReleaseRole('/api/parent/children', 'accountant')).toBe(false);
    expect(roles.isPathAllowedForPreReleaseRole('/api/parentx', 'parent')).toBe(false);
    expect(roles.isPathAllowedForPreReleaseRole('/api/fees/dues', 'accountant')).toBe(true);
    expect(roles.isPathAllowedForPreReleaseRole('/api/fees/dues', 'parent')).toBe(false);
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

  it('moves old roles over and keeps exactly their old access', async () => {
    const { planLegacyRoleMigration, applyLegacyRoleMigration } = require('../../../scripts/migrateLegacyRoles');
    const mk = (email, role) =>
      User.create({ firstName: 'Old', lastName: role, email, password: PW, role, rootAccountId: rootA._id, accountId: rootA._id });
    await mk('legacy-ta@schoolroles.example.com', 'teaching_assistant');
    await mk('legacy-dept@schoolroles.example.com', 'department_admin');
    const teacherId = (await createUser('full-teacher@schoolroles.example.com', 'teacher')).body.data._id;
    const officeId = (await createUser('full-office@schoolroles.example.com', 'registrar')).body.data._id;
    expect(teacherId && officeId).toBeTruthy();

    // Before: what each old role may and may not do.
    const tokenOf = async (email) => (await login(email)).body.token;
    const pageStatus = async (email) => (await as(await tokenOf(email)).post('/api/pages').send({})).status;
    const holdsStatus = async (email) => (await as(await tokenOf(email)).get('/api/registrar/holds')).status;
    const before = {
      taPage: await pageStatus('legacy-ta@schoolroles.example.com'),
      deptHolds: await holdsStatus('legacy-dept@schoolroles.example.com'),
      deptDash: (await as(await tokenOf('legacy-dept@schoolroles.example.com')).get('/api/registrar/dashboard')).status,
    };
    expect(before.taPage).toBe(403);
    expect(before.deptHolds).toBe(403);
    expect(await pageStatus('full-teacher@schoolroles.example.com')).not.toBe(403);
    expect(await holdsStatus('full-office@schoolroles.example.com')).toBe(200);

    const db = mongoose.connection.db;
    const plan = (await planLegacyRoleMigration(db)).filter((c) => /@schoolroles\.example\.com$/.test(c.email));
    expect(plan.map((c) => `${c.from}>${c.to}`).sort()).toEqual(['department_admin>registrar', 'teaching_assistant>teacher']);
    await applyLegacyRoleMigration(db, plan);

    const ta = await User.findOne({ email: 'legacy-ta@schoolroles.example.com' }).lean();
    const dept = await User.findOne({ email: 'legacy-dept@schoolroles.example.com' }).lean();
    expect(ta.role).toBe('teacher');
    expect(ta.duties).toEqual(['assistant']);
    expect(dept.role).toBe('registrar');
    expect(String(dept.branchAccountId)).toBe(String(rootA._id));

    // After: the same answers as before.
    expect(await pageStatus('legacy-ta@schoolroles.example.com')).toBe(before.taPage);
    expect(await holdsStatus('legacy-dept@schoolroles.example.com')).toBe(before.deptHolds);
    expect((await as(await tokenOf('legacy-dept@schoolroles.example.com')).get('/api/registrar/dashboard')).status).toBe(before.deptDash);

    // A second run changes nothing.
    const again = (await planLegacyRoleMigration(db)).filter((c) => /@schoolroles\.example\.com$/.test(c.email));
    expect(again).toEqual([]);
  });

  it('lets an admin switch duties and a branch limit on, and rejects unknown duties', async () => {
    const id = (await createUser('duty@schoolroles.example.com', 'teacher')).body.data._id;
    const ok = await as(adminToken).put(`/api/admin/users/${id}`).send({ duties: ['class_teacher', 'librarian'] });
    expect(ok.status).toBe(200);
    expect((await User.findById(id)).duties).toEqual(['class_teacher', 'librarian']);
    const bad = await as(adminToken).put(`/api/admin/users/${id}`).send({ duties: ['superuser'] });
    expect(bad.status).toBe(400);
    const branch = await as(adminToken).put(`/api/admin/users/${id}`).send({ branchAccountId: String(new mongoose.Types.ObjectId()) });
    expect(branch.status).toBe(400);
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
