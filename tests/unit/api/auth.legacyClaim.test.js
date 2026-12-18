const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

describe('Auth — legacy user claim gate', () => {
  let app;
  let User;
  let SystemAuditEvent;
  let rootA;
  let previousClaimFlag;

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    SystemAuditEvent = require('../../../models/systemAuditEvent.model');
    clearTenantCache();
  });

  beforeEach(async () => {
    clearTenantCache();
    previousClaimFlag = process.env.ALLOW_LEGACY_USER_CLAIM;
    rootA = await ensureDefaultRootAccount();
    await User.deleteMany({ email: /legacy-claim\./i });
    await SystemAuditEvent.deleteMany({ action: 'auth.legacy_user_claimed' });
  });

  afterEach(() => {
    if (previousClaimFlag === undefined) {
      delete process.env.ALLOW_LEGACY_USER_CLAIM;
    } else {
      process.env.ALLOW_LEGACY_USER_CLAIM = previousClaimFlag;
    }
  });

  afterAll(async () => {
    await User.deleteMany({ email: /legacy-claim\./i });
    await SystemAuditEvent.deleteMany({ action: 'auth.legacy_user_claimed' });
  });

  test('ALLOW_LEGACY_USER_CLAIM=true claims unscoped user into login tenant and audits', async () => {
    process.env.ALLOW_LEGACY_USER_CLAIM = 'true';

    const legacy = await User.create({
      firstName: 'Legacy',
      lastName: 'Claim',
      email: 'legacy-claim.on@example.com',
      password: 'Password1!',
      role: 'student',
      rootAccountId: undefined,
      accountId: undefined,
    });
    await User.updateOne(
      { _id: legacy._id },
      { $unset: { rootAccountId: 1, accountId: 1 } }
    );

    const res = await request(app)
      .post('/api/auth/login')
      .set('Host', 'localhost')
      .send({ email: 'legacy-claim.on@example.com', password: 'Password1!' });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();

    const claimed = await User.findById(legacy._id).lean();
    expect(String(claimed.rootAccountId)).toBe(String(rootA._id));

    const audit = await SystemAuditEvent.findOne({
      action: 'auth.legacy_user_claimed',
      entityId: String(legacy._id),
    }).lean();
    expect(audit).toBeTruthy();
    expect(String(audit.actor)).toBe(String(legacy._id));
    expect(audit.metadata?.email).toBe('legacy-claim.on@example.com');
    expect(audit.before?.rootAccountId == null).toBe(true);
    expect(String(audit.after?.rootAccountId)).toBe(String(rootA._id));
    expect(audit.createdAt).toBeInstanceOf(Date);
  });

  test('ALLOW_LEGACY_USER_CLAIM=false does not claim unscoped user', async () => {
    process.env.ALLOW_LEGACY_USER_CLAIM = 'false';

    const legacy = await User.create({
      firstName: 'Legacy',
      lastName: 'Blocked',
      email: 'legacy-claim.off@example.com',
      password: 'Password1!',
      role: 'student',
    });
    await User.updateOne(
      { _id: legacy._id },
      { $unset: { rootAccountId: 1, accountId: 1 } }
    );

    const res = await request(app)
      .post('/api/auth/login')
      .set('Host', 'localhost')
      .send({ email: 'legacy-claim.off@example.com', password: 'Password1!' });

    expect(res.status).toBe(401);

    const untouched = await User.findById(legacy._id).lean();
    expect(untouched.rootAccountId == null).toBe(true);

    const audit = await SystemAuditEvent.findOne({
      action: 'auth.legacy_user_claimed',
      entityId: String(legacy._id),
    }).lean();
    expect(audit).toBeNull();
  });

  test('wrong password does not claim the unscoped user into the login tenant', async () => {
    process.env.ALLOW_LEGACY_USER_CLAIM = 'true';

    const legacy = await User.create({
      firstName: 'Legacy',
      lastName: 'WrongPw',
      email: 'legacy-claim.wrongpw@example.com',
      password: 'Password1!',
      role: 'student',
    });
    await User.updateOne(
      { _id: legacy._id },
      { $unset: { rootAccountId: 1, accountId: 1 } }
    );

    const res = await request(app)
      .post('/api/auth/login')
      .set('Host', 'localhost')
      .send({ email: 'legacy-claim.wrongpw@example.com', password: 'NotThePassword1!' });

    expect(res.status).toBe(401);

    const untouched = await User.findById(legacy._id).lean();
    expect(untouched.rootAccountId == null).toBe(true);

    const audit = await SystemAuditEvent.findOne({
      action: 'auth.legacy_user_claimed',
      entityId: String(legacy._id),
    }).lean();
    expect(audit).toBeNull();
  });

  describe('another school', () => {
    let Account;
    let rootB;

    beforeEach(async () => {
      Account = require('../../../models/account.model');
      await Account.deleteMany({ code: 'LEGACYB' });
      rootB = await Account.create({ name: 'Legacy School B', code: 'LEGACYB', parentAccountId: null, institutionMode: 'school' });
    });

    afterEach(async () => {
      await Account.deleteMany({ code: 'LEGACYB' });
    });

    async function unscopedAdmin(email) {
      const legacy = await User.create({ firstName: 'Legacy', lastName: 'Admin', email, password: 'Password1!', role: 'admin' });
      await User.updateOne({ _id: legacy._id }, { $unset: { rootAccountId: 1, accountId: 1 } });
      return legacy;
    }

    test('a legacy account cannot claim itself into a school other than the default one', async () => {
      process.env.ALLOW_LEGACY_USER_CLAIM = 'true';
      const legacy = await unscopedAdmin('legacy-claim.otherschool@example.com');

      const res = await request(app)
        .post('/api/auth/login')
        .set('Host', 'localhost')
        .set('X-Account-Id', String(rootB._id))
        .send({ email: 'legacy-claim.otherschool@example.com', password: 'Password1!' });

      expect(res.status).toBe(401);
      expect((await User.findById(legacy._id).lean()).rootAccountId == null).toBe(true);
    });

    test("a legacy account's token does not work inside another school", async () => {
      const legacy = await unscopedAdmin('legacy-claim.token@example.com');
      const token = (await User.findById(legacy._id)).getSignedJwtToken();

      const own = await request(app).get('/api/auth/me').set('Host', 'localhost').set('Authorization', `Bearer ${token}`);
      expect(own.status).toBe(200);

      const other = await request(app)
        .get('/api/admin/users')
        .set('Host', 'localhost')
        .set('X-Account-Id', String(rootB._id))
        .set('Authorization', `Bearer ${token}`);
      expect(other.status).toBe(403);
    });
  });
});
