jest.mock('../../../utils/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const request = require('supertest');
const { waitForMongoConnection } = require('../../helpers');
const { clearTenantCache } = require('../../../middleware/tenant');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

describe('Auth — forgot password is scoped to the request school', () => {
  let app;
  let Account;
  let AccountDomain;
  let User;
  let PasswordResetToken;
  let rootA;
  let rootB;
  let userA;
  let userB;
  const email = 'forgot-tenant.shared@example.com';

  beforeAll(async () => {
    await waitForMongoConnection();
    app = require('../../../server');
    Account = require('../../../models/account.model');
    AccountDomain = require('../../../models/accountDomain.model');
    User = require('../../../models/user.model');
    PasswordResetToken = require('../../../models/passwordResetToken.model');
  });

  beforeEach(async () => {
    clearTenantCache();
    await User.deleteMany({ email });
    await AccountDomain.deleteMany({ host: 'forgot-schoolb.test' });
    await Account.deleteMany({ code: 'FORGOTB' });

    rootA = await ensureDefaultRootAccount();
    rootB = await Account.create({
      name: 'Forgot School B',
      code: 'FORGOTB',
      parentAccountId: null,
      institutionMode: 'school',
    });
    await AccountDomain.create({
      rootAccountId: rootB._id,
      host: 'forgot-schoolb.test',
      isPrimary: true,
      verifiedAt: new Date(),
    });

    // Same email at two schools; create B first so an unscoped findOne would pick it.
    userB = await User.create({
      firstName: 'Same',
      lastName: 'B',
      email,
      password: 'Password1!',
      role: 'student',
      rootAccountId: rootB._id,
      accountId: rootB._id,
    });
    userA = await User.create({
      firstName: 'Same',
      lastName: 'A',
      email,
      password: 'Password1!',
      role: 'student',
      rootAccountId: rootA._id,
      accountId: rootA._id,
    });
    await PasswordResetToken.deleteMany({ user: { $in: [userA._id, userB._id] } });
  });

  afterAll(async () => {
    await PasswordResetToken.deleteMany({ user: { $in: [userA?._id, userB?._id].filter(Boolean) } });
    await User.deleteMany({ email });
    await AccountDomain.deleteMany({ host: 'forgot-schoolb.test' });
    await Account.deleteMany({ code: 'FORGOTB' });
  });

  test('reset from school A issues a token for the school A account', async () => {
    const res = await request(app)
      .post('/api/auth/forgot-password')
      .set('Host', 'localhost')
      .send({ email });

    expect(res.status).toBe(200);
    expect(await PasswordResetToken.countDocuments({ user: userA._id })).toBe(1);
    expect(await PasswordResetToken.countDocuments({ user: userB._id })).toBe(0);
  });

  test('reset from school B host issues a token for the school B account', async () => {
    const res = await request(app)
      .post('/api/auth/forgot-password')
      .set('Host', 'forgot-schoolb.test')
      .send({ email });

    expect(res.status).toBe(200);
    expect(await PasswordResetToken.countDocuments({ user: userB._id })).toBe(1);
    expect(await PasswordResetToken.countDocuments({ user: userA._id })).toBe(0);
  });
});
