// Admin user list and the full account lifecycle, checking the database after every step
// and the permission boundaries (other school, non-admin roles, old tokens).
const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { provisionRootAccount } = require('../../../services/tenancy/provisionAccount.service');

jest.mock('../../../utils/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const PW = 'Password1!';
const A = 'localhost';
const B = 'lifecycleb.test';

describe('admin user list and account lifecycle', () => {
  let app;
  let Account;
  let AccountDomain;
  let AccountUser;
  let AccountInvite;
  let Pseudonym;
  let User;
  let LoginActivity;
  let rootA;
  let adminA;
  let adminB;

  const login = (email, host = A) => request(app).post('/api/auth/login').set('Host', host).send({ email, password: PW });
  const as = (token, host = A) => ({
    get: (p) => request(app).get(p).set('Host', host).set('Authorization', `Bearer ${token}`),
    post: (p) => request(app).post(p).set('Host', host).set('Authorization', `Bearer ${token}`),
    put: (p) => request(app).put(p).set('Host', host).set('Authorization', `Bearer ${token}`),
    patch: (p) => request(app).patch(p).set('Host', host).set('Authorization', `Bearer ${token}`),
    delete: (p) => request(app).delete(p).set('Host', host).set('Authorization', `Bearer ${token}`),
  });
  const createUser = async (email, role = 'student') => {
    const res = await as(adminA).post('/api/admin/users').send({ firstName: 'Life', lastName: 'Cycle', email, password: PW, role });
    expect(res.status).toBe(201);
    return res.body.data._id;
  };
  const listEmails = async (token = adminA, query = '') =>
    ((await as(token).get(`/api/admin/users${query}`)).body.data || []).map((u) => u.email);

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    AccountUser = require('../../../models/accountUser.model');
    AccountInvite = require('../../../models/accountInvite.model');
    Pseudonym = require('../../../models/pseudonym.model');
    User = require('../../../models/user.model');
    LoginActivity = require('../../../models/loginActivity.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await Promise.all([
      Account.deleteMany({}),
      AccountDomain.deleteMany({}),
      AccountUser.deleteMany({}),
      AccountInvite.deleteMany({}),
      Pseudonym.deleteMany({}),
      LoginActivity.deleteMany({}),
      User.deleteMany({ email: /lifecycle\./i }),
    ]);
    rootA = await ensureDefaultRootAccount();
    await provisionRootAccount({
      name: 'Lifecycle School B',
      code: 'LIFECYCLEB',
      host: B,
      adminEmail: 'admin@lifecycle.b.example.com',
      adminPassword: PW,
      adminFirstName: 'Admin',
      adminLastName: 'B',
    });
    const a = await User.create({
      firstName: 'Admin', lastName: 'A', email: 'admin@lifecycle.a.example.com', password: PW,
      role: 'admin', rootAccountId: rootA._id, accountId: rootA._id,
    });
    const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');
    await ensureAccountMembership({ user: a, rootAccountId: rootA._id, role: 'admin' });
    adminA = (await login('admin@lifecycle.a.example.com')).body.token;
    adminB = (await login('admin@lifecycle.b.example.com', B)).body.token;
    expect(adminA).toBeTruthy();
    expect(adminB).toBeTruthy();
  });

  afterAll(async () => {
    clearTenantCache();
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });

  describe('the list', () => {
    it('includes users who never signed in, with no last sign-in', async () => {
      const id = await createUser('never@lifecycle.a.example.com');
      const res = await as(adminA).get('/api/admin/users');
      const row = res.body.data.find((u) => String(u._id) === String(id));
      expect(row).toBeTruthy();
      expect(row.lastLogin).toBeNull();
      expect(row.status).toBe('active');
    });

    it('marks an old never-signed-in account inactive, and it still lists', async () => {
      const id = await createUser('old@lifecycle.a.example.com');
      await User.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { createdAt: new Date(Date.now() - 40 * 864e5) } });
      const row = (await as(adminA).get('/api/admin/users')).body.data.find((u) => String(u._id) === String(id));
      expect(row.status).toBe('inactive');
      expect(await listEmails(adminA, '?status=inactive')).toContain('old@lifecycle.a.example.com');
    });

    it('pages through every user', async () => {
      for (const n of [1, 2, 3]) await createUser(`page${n}@lifecycle.a.example.com`);
      const p1 = await as(adminA).get('/api/admin/users?limit=2&page=1');
      const p2 = await as(adminA).get('/api/admin/users?limit=2&page=2');
      expect(p1.body.pagination.total).toBe(4); // 3 users + admin A
      expect(p1.body.pagination.totalPages).toBe(2);
      const ids = [...p1.body.data, ...p2.body.data].map((u) => String(u._id));
      expect(new Set(ids).size).toBe(4);
    });

    it('shows the latest sign-in from history for older accounts without lastLogin', async () => {
      const id = await createUser('legacy@lifecycle.a.example.com');
      const latest = new Date(Date.now() - 2 * 864e5);
      await LoginActivity.create([
        { userId: id, timestamp: new Date(Date.now() - 9 * 864e5), ipAddress: '127.0.0.1', userAgent: 'jest', success: true },
        { userId: id, timestamp: latest, ipAddress: '127.0.0.1', userAgent: 'jest', success: true },
        { userId: id, timestamp: new Date(), ipAddress: '127.0.0.1', userAgent: 'jest', success: false },
      ]);
      const row = (await as(adminA).get('/api/admin/users')).body.data.find((u) => String(u._id) === String(id));
      expect(new Date(row.lastLogin).getTime()).toBe(latest.getTime());
    });

    it("never shows another school's users", async () => {
      await createUser('mine@lifecycle.a.example.com');
      expect(await listEmails(adminB)).not.toContain('mine@lifecycle.a.example.com');
      expect(await listEmails(adminA)).not.toContain('admin@lifecycle.b.example.com');
    });
  });

  it('create: user, login id and membership are written in the right school', async () => {
    const id = await createUser('create@lifecycle.a.example.com', 'teacher');
    const user = await User.findById(id).lean();
    expect(String(user.rootAccountId)).toBe(String(rootA._id));
    expect(user.accountStatus).not.toBe('suspended');
    expect(await Pseudonym.countDocuments({ userId: id, rootAccountId: rootA._id })).toBe(1);
    const m = await AccountUser.findOne({ userId: id }).lean();
    expect(String(m.rootAccountId)).toBe(String(rootA._id));
    expect(m.roles).toContain('teacher');
    expect((await login('create@lifecycle.a.example.com')).status).toBe(200);
  });

  it('invite: the invite is stored, accepting it creates a listed user in the inviting school', async () => {
    const inv = await as(adminA).post('/api/admin/invites').send({ email: 'invited@lifecycle.a.example.com', role: 'teacher' });
    expect(inv.status).toBe(201);
    const stored = await AccountInvite.findOne({ email: 'invited@lifecycle.a.example.com' }).lean();
    expect(String(stored.rootAccountId)).toBe(String(rootA._id));
    expect(stored.role).toBe('teacher');
    const token = new URL(inv.body.data.inviteUrl).searchParams.get('token');
    expect(JSON.stringify(stored)).not.toContain(token); // only a hash of the invite token is kept

    const accept = await request(app).post('/api/auth/accept-invite').set('Host', A)
      .send({ token, firstName: 'Invited', lastName: 'Teacher', password: PW });
    expect(accept.status).toBe(201);
    const user = await User.findOne({ email: 'invited@lifecycle.a.example.com' }).lean();
    expect(String(user.rootAccountId)).toBe(String(rootA._id));
    expect(user.role).toBe('teacher');
    expect(await listEmails()).toContain('invited@lifecycle.a.example.com');
    const again = await request(app).post('/api/auth/accept-invite').set('Host', A)
      .send({ token, firstName: 'Invited', lastName: 'Twice', password: PW });
    expect(again.status).toBeGreaterThanOrEqual(400);
  });

  it('suspend and restore: database, old tokens and sign-in all follow', async () => {
    const id = await createUser('susp@lifecycle.a.example.com');
    const before = await User.findById(id).lean();
    const oldToken = (await login('susp@lifecycle.a.example.com')).body.token;
    expect((await as(oldToken).get('/api/auth/me')).status).toBe(200);

    expect((await as(adminA).patch(`/api/admin/users/${id}/status`).send({ status: 'suspended' })).status).toBe(200);
    const suspended = await User.findById(id).lean();
    expect(suspended.accountStatus).toBe('suspended');
    expect(suspended.tokenVersion).toBe((before.tokenVersion || 0) + 1);
    expect((await as(oldToken).get('/api/auth/me')).status).toBe(403); // "your account has been suspended"
    expect((await login('susp@lifecycle.a.example.com')).status).toBe(403);
    const row = (await as(adminA).get('/api/admin/users')).body.data.find((u) => String(u._id) === String(id));
    expect(row.status).toBe('suspended');

    expect((await as(adminA).patch(`/api/admin/users/${id}/status`).send({ status: 'active' })).status).toBe(200);
    expect((await User.findById(id).lean()).accountStatus).toBe('active');
    expect((await as(oldToken).get('/api/auth/me')).status).toBe(401); // restoring does not revive old sessions
    const fresh = (await login('susp@lifecycle.a.example.com')).body.token;
    expect((await as(fresh).get('/api/auth/me')).status).toBe(200);
  });

  it('role change: database and membership update, and a demotion takes effect on the existing token', async () => {
    const id = await createUser('role@lifecycle.a.example.com', 'teacher');
    expect((await as(adminA).put(`/api/admin/users/${id}`).send({ role: 'admin' })).status).toBe(200);
    expect((await User.findById(id).lean()).role).toBe('admin');
    expect((await AccountUser.findOne({ userId: id }).lean()).roles).toContain('admin');
    const token = (await login('role@lifecycle.a.example.com')).body.token;
    expect((await as(token).get('/api/admin/users')).status).toBe(200);

    expect((await as(adminA).put(`/api/admin/users/${id}`).send({ role: 'student' })).status).toBe(200);
    expect((await User.findById(id).lean()).role).toBe('student');
    expect((await AccountUser.findOne({ userId: id }).lean()).roles).toContain('student');
    expect((await as(token).get('/api/admin/users')).status).toBe(403);
    expect((await as(adminA).put(`/api/admin/users/${id}`).send({ role: 'platform_admin' })).status).toBe(400);
  });

  it('delete: the user and membership are removed and the old token stops working', async () => {
    const id = await createUser('del@lifecycle.a.example.com');
    const token = (await login('del@lifecycle.a.example.com')).body.token;
    expect((await as(adminA).delete(`/api/admin/users/${id}`)).status).toBe(200);
    expect(await User.exists({ _id: id })).toBeNull();
    expect(await AccountUser.countDocuments({ userId: id })).toBe(0);
    expect((await as(token).get('/api/auth/me')).status).toBe(401);
    expect((await login('del@lifecycle.a.example.com')).status).toBe(401);
    expect(await listEmails()).not.toContain('del@lifecycle.a.example.com');
  });

  it('guards: an admin cannot suspend or delete themselves, or remove the last admin', async () => {
    const me = (await as(adminA).get('/api/auth/me')).body;
    const myId = me.user?.id;
    expect(myId).toBeTruthy();
    expect((await as(adminA).patch(`/api/admin/users/${myId}/status`).send({ status: 'suspended' })).status).toBe(400);
    expect((await as(adminA).delete(`/api/admin/users/${myId}`)).status).toBe(400);
    expect((await as(adminA).put(`/api/admin/users/${myId}`).send({ role: 'teacher' })).status).toBe(400);
    expect((await User.findById(myId).lean()).role).toBe('admin');
  });

  it("another school's admin gets 404 for every action and nothing changes", async () => {
    const id = await createUser('target@lifecycle.a.example.com');
    const snapshot = await User.findById(id).lean();
    expect((await as(adminB, B).put(`/api/admin/users/${id}`).send({ role: 'admin', firstName: 'Hacked' })).status).toBe(404);
    expect((await as(adminB, B).patch(`/api/admin/users/${id}/status`).send({ status: 'suspended' })).status).toBe(404);
    expect((await as(adminB, B).delete(`/api/admin/users/${id}`)).status).toBe(404);
    const after = await User.findById(id).lean();
    expect(after.role).toBe(snapshot.role);
    expect(after.firstName).toBe(snapshot.firstName);
    expect(after.accountStatus).toBe(snapshot.accountStatus);
    expect(after.tokenVersion).toBe(snapshot.tokenVersion);
  });

  it.each(['teacher', 'student'])('a %s gets 403 on every admin user endpoint', async (role) => {
    const target = await createUser(`target-${role}@lifecycle.a.example.com`);
    await createUser(`caller-${role}@lifecycle.a.example.com`, role);
    const t = (await login(`caller-${role}@lifecycle.a.example.com`)).body.token;
    expect((await as(t).get('/api/admin/users')).status).toBe(403);
    expect((await as(t).post('/api/admin/users').send({ firstName: 'x', lastName: 'y', email: `x-${role}@lifecycle.a.example.com`, password: PW })).status).toBe(403);
    expect((await as(t).post('/api/admin/invites').send({ email: `y-${role}@lifecycle.a.example.com` })).status).toBe(403);
    expect((await as(t).put(`/api/admin/users/${target}`).send({ role: 'admin' })).status).toBe(403);
    expect((await as(t).patch(`/api/admin/users/${target}/status`).send({ status: 'suspended' })).status).toBe(403);
    expect((await as(t).delete(`/api/admin/users/${target}`)).status).toBe(403);
    expect(await User.exists({ email: `x-${role}@lifecycle.a.example.com` })).toBeNull();
    expect((await User.findById(target).lean()).role).toBe('student');
  });
});
