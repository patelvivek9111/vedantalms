const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const EMAIL = 'lockout-user@login-lockout.example.com';
const PASSWORD = 'Password1!';

describe('Auth — login lockout is per account and IP', () => {
  let app;
  let User;
  let LoginActivity;
  let Pseudonym;
  let AccountUser;
  let user;

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    User = require('../../../models/user.model');
    LoginActivity = require('../../../models/loginActivity.model');
    Pseudonym = require('../../../models/pseudonym.model');
    AccountUser = require('../../../models/accountUser.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    const root = await ensureDefaultRootAccount();
    const previousIds = (await User.find({ email: /login-lockout\.example\.com/i }).select('_id').lean()).map((u) => u._id);
    await Pseudonym.deleteMany({ userId: { $in: previousIds } });
    await AccountUser.deleteMany({ userId: { $in: previousIds } });
    await User.deleteMany({ email: /login-lockout\.example\.com/i });
    user = await User.create({
      firstName: 'Lock',
      lastName: 'Out',
      email: EMAIL,
      password: PASSWORD,
      role: 'teacher',
      rootAccountId: root._id,
      accountId: root._id,
    });
    await LoginActivity.deleteMany({ userId: user._id });
  });

  afterAll(async () => {
    if (user) await LoginActivity.deleteMany({ userId: user._id });
    await User.deleteMany({ email: /login-lockout\.example\.com/i });
  });

  const login = (password) => request(app).post('/api/auth/login').send({ email: EMAIL, password });

  const recordFailures = (count, ipAddress) =>
    LoginActivity.insertMany(
      Array.from({ length: count }, () => ({
        userId: user._id,
        ipAddress,
        userAgent: 'test',
        success: false,
        failureReason: 'Invalid password',
        timestamp: new Date(),
      }))
    );

  test('failures from another IP do not lock the real user out', async () => {
    await recordFailures(6, '203.0.113.50');
    const res = await login(PASSWORD);
    expect(res.status).toBe(200);
  });

  test('repeated failures from the same IP lock that IP out, even with the right password', async () => {
    for (let i = 0; i < 5; i += 1) {
      const bad = await login('WrongPassword1!');
      expect(bad.status).toBe(401);
    }
    const res = await login(PASSWORD);
    expect(res.status).toBe(429);
  });

  test('guessing spread across many IPs still locks the account at the higher threshold', async () => {
    for (let i = 0; i < 50; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await recordFailures(1, `198.51.100.${i}`);
    }
    const res = await login(PASSWORD);
    expect(res.status).toBe(429);
  });

  test('below the account-wide threshold, scattered failures do not lock the account', async () => {
    for (let i = 0; i < 20; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await recordFailures(1, `198.51.100.${i}`);
    }
    const res = await login(PASSWORD);
    expect(res.status).toBe(200);
  });
});
