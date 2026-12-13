const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /recreated-user\.example\.com$/i;
const EMAIL = 'pat@recreated-user.example.com';
const PASSWORD = 'Password1!';

describe('Auth — deleted and re-created users can log in again', () => {
  let app;
  let User;
  let Pseudonym;
  let AccountUser;
  let Account;
  let LoginActivity;
  let deleteUserAndRelatedData;
  let ensureAccountMembership;
  let root;

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    Pseudonym = require('../../../models/pseudonym.model');
    AccountUser = require('../../../models/accountUser.model');
    Account = require('../../../models/account.model');
    LoginActivity = require('../../../models/loginActivity.model');
    ({ deleteUserAndRelatedData } = require('../../../services/userDeleteCascade.service'));
    ({ ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service'));
  });

  async function cleanup() {
    const ids = (await User.find({ email: DOMAIN }).select('_id').lean()).map((u) => u._id);
    await LoginActivity.deleteMany({ userId: { $in: ids } });
    await Pseudonym.deleteMany({ uniqueId: DOMAIN });
    await AccountUser.deleteMany({ userId: { $in: ids } });
    await User.deleteMany({ email: DOMAIN });
  }

  beforeEach(async () => {
    clearTenantCache();
    root = await ensureDefaultRootAccount();
    await cleanup();
  });

  afterAll(cleanup);

  const makeUser = (overrides = {}) =>
    User.create({
      firstName: 'Pat',
      lastName: 'Recreated',
      email: EMAIL,
      password: PASSWORD,
      role: 'student',
      rootAccountId: root._id,
      accountId: root._id,
      ...overrides,
    });

  const login = (email = EMAIL) => request(app).post('/api/auth/login').send({ email, password: PASSWORD });

  test('first login creates the login id for the user', async () => {
    const u = await makeUser();
    const res = await login();
    expect(res.status).toBe(200);
    const pseudo = await Pseudonym.findOne({ rootAccountId: root._id, uniqueId: EMAIL }).lean();
    expect(String(pseudo.userId)).toBe(String(u._id));
  });

  test('deleting a user removes their login ids and memberships', async () => {
    const u = await makeUser();
    expect((await login()).status).toBe(200);
    expect(await Pseudonym.countDocuments({ userId: u._id })).toBe(1);

    const result = await deleteUserAndRelatedData(u._id);
    expect(result.ok).toBe(true);
    expect(await Pseudonym.countDocuments({ userId: u._id })).toBe(0);
    expect(await AccountUser.countDocuments({ userId: u._id })).toBe(0);
  });

  test('delete, re-create with the same email, log in: 200 and the login id moves to the new user', async () => {
    const first = await makeUser();
    expect((await login()).status).toBe(200);
    await deleteUserAndRelatedData(first._id);

    const second = await makeUser();
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    const pseudo = await Pseudonym.findOne({ rootAccountId: root._id, uniqueId: EMAIL }).lean();
    expect(String(pseudo.userId)).toBe(String(second._id));
  });

  test('a login id left behind by an older deletion (orphan) is repaired on login', async () => {
    const first = await makeUser();
    expect((await login()).status).toBe(200);
    // Simulate the pre-fix delete path: user row removed, login id left behind.
    await User.deleteOne({ _id: first._id });
    expect(await Pseudonym.countDocuments({ userId: first._id })).toBe(1);

    const second = await makeUser();
    const res = await login();
    expect(res.status).toBe(200);
    const pseudo = await Pseudonym.findOne({ rootAccountId: root._id, uniqueId: EMAIL }).lean();
    expect(String(pseudo.userId)).toBe(String(second._id));
    expect(pseudo.workflowState).toBe('active');
  });

  test('a login id that belongs to a different, existing user is never reassigned', async () => {
    const owner = await makeUser({ email: 'owner@recreated-user.example.com' });
    await ensureAccountMembership({ user: owner, rootAccountId: root._id, accountId: root._id, role: 'student' });
    const pseudo = await Pseudonym.findOne({ userId: owner._id }).lean();
    // A second, existing user whose email is changed to the owner's login id.
    const other = await makeUser({ email: 'other@recreated-user.example.com' });
    await expect(
      ensureAccountMembership({
        user: Object.assign(other, { email: 'owner@recreated-user.example.com' }),
        rootAccountId: root._id,
        accountId: root._id,
        role: 'student',
      })
    ).rejects.toMatchObject({ code: 'LOGIN_ID_CONFLICT', statusCode: 409 });
    const after = await Pseudonym.findById(pseudo._id).lean();
    expect(String(after.userId)).toBe(String(owner._id));
  });

  test('an orphaned login id is not handed to a user whose email does not match it', async () => {
    const first = await makeUser();
    await ensureAccountMembership({ user: first, rootAccountId: root._id, accountId: root._id, role: 'student' });
    await User.deleteOne({ _id: first._id });
    const pseudo = await Pseudonym.findOne({ uniqueId: EMAIL }).lean();

    const { reassignOrphanedLoginId } = require('../../../services/tenancy/accountMembership.service');
    const stranger = await makeUser({ email: 'stranger@recreated-user.example.com' });
    await expect(reassignOrphanedLoginId({ pseudonym: pseudo, user: stranger, rootAccountId: root._id }))
      .rejects.toMatchObject({ code: 'LOGIN_ID_CONFLICT' });
    const after = await Pseudonym.findById(pseudo._id).lean();
    expect(String(after.userId)).toBe(String(first._id));
  });

  test('an orphaned login id is not handed to a user from another school', async () => {
    const otherRoot = await Account.create({ name: 'Recreated Other School', code: `RECREATED${Date.now()}`, workflowState: 'active' });
    try {
      const first = await makeUser();
      await ensureAccountMembership({ user: first, rootAccountId: root._id, accountId: root._id, role: 'student' });
      await User.deleteOne({ _id: first._id });
      const pseudo = await Pseudonym.findOne({ uniqueId: EMAIL, rootAccountId: root._id }).lean();

      const { reassignOrphanedLoginId } = require('../../../services/tenancy/accountMembership.service');
      const elsewhere = await makeUser({ rootAccountId: otherRoot._id, accountId: otherRoot._id });
      await expect(reassignOrphanedLoginId({ pseudonym: pseudo, user: elsewhere, rootAccountId: root._id }))
        .rejects.toMatchObject({ code: 'LOGIN_ID_CONFLICT' });
      const after = await Pseudonym.findById(pseudo._id).lean();
      expect(String(after.userId)).toBe(String(first._id));
    } finally {
      await Account.deleteOne({ _id: otherRoot._id });
    }
  });

  test('concurrent logins of a re-created user reassign the orphan exactly once and all succeed', async () => {
    const first = await makeUser();
    await ensureAccountMembership({ user: first, rootAccountId: root._id, accountId: root._id, role: 'student' });
    await User.deleteOne({ _id: first._id });

    const second = await makeUser();
    const results = await Promise.all(Array.from({ length: 6 }, () => login()));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    const pseudos = await Pseudonym.find({ rootAccountId: root._id, uniqueId: EMAIL }).lean();
    expect(pseudos).toHaveLength(1);
    expect(String(pseudos[0].userId)).toBe(String(second._id));
  });

  test('two different new users racing for the same orphan: exactly one wins, the other is refused', async () => {
    const first = await makeUser();
    await ensureAccountMembership({ user: first, rootAccountId: root._id, accountId: root._id, role: 'student' });
    await User.deleteOne({ _id: first._id });
    const pseudo = await Pseudonym.findOne({ uniqueId: EMAIL }).lean();

    const { reassignOrphanedLoginId } = require('../../../services/tenancy/accountMembership.service');
    // Emails are unique per school, so the realistic contender is an unscoped (legacy) user with the same email.
    const a = await makeUser();
    const b = await makeUser({ rootAccountId: null, accountId: null });
    const outcomes = await Promise.allSettled([
      reassignOrphanedLoginId({ pseudonym: pseudo, user: a, rootAccountId: root._id }),
      reassignOrphanedLoginId({ pseudonym: pseudo, user: b, rootAccountId: root._id }),
    ]);
    const won = outcomes.filter((o) => o.status === 'fulfilled');
    const lost = outcomes.filter((o) => o.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0].reason.code).toBe('LOGIN_ID_CONFLICT');
    const after = await Pseudonym.findById(pseudo._id).lean();
    expect([String(a._id), String(b._id)]).toContain(String(after.userId));
  });

  test('admin re-creates a deleted user through the API and the new user can log in', async () => {
    const admin = await makeUser({ email: 'admin@recreated-user.example.com', role: 'admin' });
    const adminLogin = await login('admin@recreated-user.example.com');
    expect(adminLogin.status).toBe(200);
    const auth = { Authorization: `Bearer ${adminLogin.body.token}` };

    const created = await request(app).post('/api/admin/users').set(auth)
      .send({ firstName: 'Pat', lastName: 'One', email: EMAIL, password: PASSWORD, role: 'student' });
    expect(created.status).toBe(201);
    expect((await login()).status).toBe(200);

    const del = await request(app).delete(`/api/admin/users/${created.body.data._id}`).set(auth);
    expect(del.status).toBe(200);
    expect((await login()).status).toBe(401);

    const again = await request(app).post('/api/admin/users').set(auth)
      .send({ firstName: 'Pat', lastName: 'Two', email: EMAIL, password: PASSWORD, role: 'student' });
    expect(again.status).toBe(201);
    const res = await login();
    expect(res.status).toBe(200);
    const me = await request(app).get('/api/auth/me').set({ Authorization: `Bearer ${res.body.token}` });
    expect(me.body.user.lastName).toBe('Two');
  });
});
