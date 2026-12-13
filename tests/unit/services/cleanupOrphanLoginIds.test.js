const { waitForMongoConnection } = require('../../helpers');
const { ensureDefaultRootAccount } = require('../../../services/tenancy/ensureDefaultRootAccount.service');

const DOMAIN = /orphan-cleanup\.example\.com$/i;

describe('cleanupOrphanLoginIds script', () => {
  let User;
  let Pseudonym;
  let AccountUser;
  let ensureAccountMembership;
  let cleanupOrphanLoginIds;
  let root;

  beforeAll(async () => {
    await waitForMongoConnection();
    User = require('../../../models/user.model');
    Pseudonym = require('../../../models/pseudonym.model');
    AccountUser = require('../../../models/accountUser.model');
    ({ ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service'));
    ({ cleanupOrphanLoginIds } = require('../../../scripts/cleanupOrphanLoginIds'));
  });

  async function cleanup() {
    const ids = (await User.find({ email: DOMAIN }).select('_id').lean()).map((u) => u._id);
    const orphanIds = (await Pseudonym.find({ uniqueId: DOMAIN }).select('userId').lean()).map((p) => p.userId);
    await Pseudonym.deleteMany({ uniqueId: DOMAIN });
    await AccountUser.deleteMany({ userId: { $in: [...ids, ...orphanIds] } });
    await User.deleteMany({ email: DOMAIN });
  }

  beforeEach(async () => {
    root = await ensureDefaultRootAccount();
    await cleanup();
  });
  afterAll(cleanup);

  async function userWithLogin(email) {
    const u = await User.create({
      firstName: 'O', lastName: 'C', email, password: 'Password1!', role: 'student',
      rootAccountId: root._id, accountId: root._id,
    });
    await ensureAccountMembership({ user: u, rootAccountId: root._id, accountId: root._id, role: 'student' });
    return u;
  }

  const ours = (report) => ({
    loginIds: report.orphanLoginIds.filter((p) => DOMAIN.test(p.loginId)),
  });

  test('dry run lists orphans and changes nothing; apply removes only orphans', async () => {
    const keep = await userWithLogin('keep@orphan-cleanup.example.com');
    const gone = await userWithLogin('gone@orphan-cleanup.example.com');
    await User.deleteOne({ _id: gone._id });

    const dry = await cleanupOrphanLoginIds({ apply: false });
    expect(dry.mode).toBe('dry-run');
    expect(ours(dry).loginIds.map((p) => p.loginId)).toEqual(['gone@orphan-cleanup.example.com']);
    expect(dry.orphanMemberships.some((m) => m.userId === String(gone._id))).toBe(true);
    expect(await Pseudonym.countDocuments({ userId: gone._id })).toBe(1);

    const applied = await cleanupOrphanLoginIds({ apply: true });
    expect(applied.deleted.loginIds).toBeGreaterThanOrEqual(1);
    expect(await Pseudonym.countDocuments({ userId: gone._id })).toBe(0);
    expect(await AccountUser.countDocuments({ userId: gone._id })).toBe(0);
    expect(await Pseudonym.countDocuments({ userId: keep._id })).toBe(1);
    expect(await AccountUser.countDocuments({ userId: keep._id })).toBe(1);
  });
});
