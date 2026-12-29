const mongoose = require('mongoose');
const { createMongoMemoryServer } = require('../../mongoMemoryServer');
const User = require('../../../models/user.model');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');
const { createPlatformAdminOnStart } = require('../../../services/platformAdminStartup.service');

const PASSWORD = 'Long-enough-pass-1';

describe('platformAdminStartup.service', () => {
  let mongoServer;
  let root;
  let logger;

  const run = (email, password = PASSWORD) =>
    createPlatformAdminOnStart({
      rootAccountId: root._id,
      logger,
      env: { PLATFORM_ADMIN_EMAIL: email, PLATFORM_ADMIN_PASSWORD: password },
    });

  beforeAll(async () => {
    mongoServer = await createMongoMemoryServer();
    await mongoose.connect(mongoServer.getUri());
    root = await ensureDefaultRootAccount();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  beforeEach(async () => {
    logger = { info: jest.fn(), warn: jest.fn() };
    await User.deleteMany({});
  });

  it('does nothing when the settings are not there', async () => {
    expect(await createPlatformAdminOnStart({ rootAccountId: root._id, logger, env: {} })).toBeNull();
    expect(await User.countDocuments({})).toBe(0);
  });

  it('creates a working admin once, and never logs the email or password', async () => {
    expect(await run('Boss@Example.com')).toBe('created');
    const user = await User.findOne({ email: 'boss@example.com' }).select('+password');
    expect(user.role).toBe('platform_admin');
    expect(await user.matchPassword(PASSWORD)).toBe(true);

    expect(await run('boss@example.com', 'Another-password-2')).toBe('already_exists');
    const after = await User.findOne({ email: 'boss@example.com' }).select('+password');
    expect(await after.matchPassword(PASSWORD)).toBe(true);

    const logged = JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls]);
    expect(logged).not.toMatch(/boss@example\.com/i);
    expect(logged).not.toContain(PASSWORD);
  });

  it('leaves an existing school login alone', async () => {
    await User.create({ firstName: 'A', lastName: 'B', email: 'admin@example.com', password: PASSWORD, role: 'admin', rootAccountId: root._id });
    expect(await run('admin@example.com')).toBe('email_in_use');
    expect((await User.findOne({ email: 'admin@example.com' })).role).toBe('admin');
  });

  it.each([
    ['not-an-email', PASSWORD, 'invalid_email'],
    ['boss@example.com', 'short1', 'weak_password'],
    ['boss@example.com', '', 'weak_password'],
  ])('refuses %s / %s', async (email, password, outcome) => {
    expect(await run(email, password)).toBe(outcome);
    expect(await User.countDocuments({})).toBe(0);
  });
});
