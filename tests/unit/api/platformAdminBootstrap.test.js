const request = require('supertest');
const mongoose = require('mongoose');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const {
  upsertPlatformAdmin,
  bootstrapPlatformAdminFromEnv,
} = require('../../../services/tenancy/platformAdminBootstrap.service');

const EMAIL = 'ops@platboot.example.com';
const PASSWORD = 'PlatBoot-2026-x';
const env = { PLATFORM_ADMIN_EMAIL: EMAIL, PLATFORM_ADMIN_PASSWORD: PASSWORD };

describe('platform admin bootstrap', () => {
  let app;
  let User;
  let root;

  const login = (password = PASSWORD) =>
    request(app)
      .post('/api/auth/login')
      .set('Host', 'localhost')
      .set('X-Account-Code', root.code)
      .send({ email: EMAIL, password });

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    clearTenantCache();
    root = await ensureDefaultRootAccount();
  });

  const cleanup = async () => {
    const users = await User.find({ email: EMAIL }).select('_id').lean();
    await require('../../../models/accountUser.model').deleteMany({ userId: { $in: users.map((u) => u._id) } });
    await require('../../../models/pseudonym.model').deleteMany({ uniqueId: EMAIL });
    await User.deleteMany({ email: EMAIL });
  };
  beforeEach(cleanup);

  afterAll(async () => {
    await cleanup();
    clearTenantCache();
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });

  it('does nothing when the settings are absent', async () => {
    expect(await bootstrapPlatformAdminFromEnv(root._id, {})).toEqual({ status: 'skipped' });
  });

  it('creates an admin who can sign in and open the institutions list', async () => {
    expect((await bootstrapPlatformAdminFromEnv(root._id, env)).status).toBe('created');
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('platform_admin');
    const accounts = await request(app)
      .get('/api/platform/accounts')
      .set('Host', 'localhost')
      .set('X-Account-Code', root.code)
      .set('Authorization', `Bearer ${res.body.token}`);
    expect(accounts.status).toBe(200);
  });

  it('keeps a later password change across restarts', async () => {
    await bootstrapPlatformAdminFromEnv(root._id, env);
    await upsertPlatformAdmin({ rootAccountId: root._id, email: EMAIL, password: 'Changed-2026-y' });
    expect((await bootstrapPlatformAdminFromEnv(root._id, env)).status).toBe('exists');
    expect((await login('Changed-2026-y')).status).toBe(200);
  });

  it('leaves a school account alone unless promotion is requested', async () => {
    await User.create({
      firstName: 'School', lastName: 'Admin', email: EMAIL, password: PASSWORD,
      role: 'admin', rootAccountId: root._id, accountId: root._id,
    });
    await expect(bootstrapPlatformAdminFromEnv(root._id, env)).rejects.toThrow(/already belongs/);
    await expect(upsertPlatformAdmin({ rootAccountId: root._id, email: EMAIL, password: PASSWORD }))
      .rejects.toThrow(/--promote/);
    const { user } = await upsertPlatformAdmin({ rootAccountId: root._id, email: EMAIL, promote: true });
    expect(user.role).toBe('platform_admin');
  });

  it('refuses an email used in another school, and never puts the email in what gets logged', async () => {
    const Account = require('../../../models/account.model');
    const other = await Account.create({ name: 'Other', code: `PLATBOOT${Date.now()}`, parentAccountId: null, institutionMode: 'school' });
    const teacher = await User.create({
      firstName: 'Other', lastName: 'Teacher', email: EMAIL, password: PASSWORD,
      role: 'teacher', rootAccountId: other._id, accountId: other._id,
    });
    const refused = await bootstrapPlatformAdminFromEnv(root._id, env).catch((err) => err);
    expect(refused).toBeInstanceOf(Error);
    expect(refused.message).toMatch(/another school/);
    expect(refused.message).not.toContain(EMAIL);
    expect(await User.countDocuments({ email: EMAIL }).setOptions({ skipTenantScope: true })).toBe(1);

    await User.deleteOne({ _id: teacher._id });
    await Account.deleteOne({ _id: other._id });
    for (const status of ['created', 'exists']) {
      expect(await bootstrapPlatformAdminFromEnv(root._id, env)).toEqual({ status });
    }
  });

  it('rejects a short password in production', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(
        bootstrapPlatformAdminFromEnv(root._id, { ...env, PLATFORM_ADMIN_PASSWORD: 'short1234' })
      ).rejects.toThrow(/12 characters/);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });
});
