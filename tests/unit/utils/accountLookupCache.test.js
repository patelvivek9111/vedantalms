const { waitForMongoConnection } = require('../../helpers');
const { remember, clearAccountLookups } = require('../../../utils/accountLookupCache');

describe('school lookup cache', () => {
  const before = process.env.ACCOUNT_LOOKUP_CACHE_MS;
  beforeEach(() => {
    process.env.ACCOUNT_LOOKUP_CACHE_MS = '30000';
    clearAccountLookups();
  });
  afterAll(() => {
    if (before === undefined) delete process.env.ACCOUNT_LOOKUP_CACHE_MS;
    else process.env.ACCOUNT_LOOKUP_CACHE_MS = before;
    clearAccountLookups();
  });

  test('requests at the same time share one lookup, and it is kept', async () => {
    const load = jest.fn(async () => ({ name: 'A' }));
    await Promise.all([remember('k', load), remember('k', load)]);
    await remember('k', load);
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('empty answers and failures are not kept', async () => {
    const nothing = jest.fn(async () => null);
    await remember('none', nothing);
    await remember('none', nothing);
    expect(nothing).toHaveBeenCalledTimes(2);
    await expect(remember('bad', async () => { throw new Error('down'); })).rejects.toThrow('down');
    expect(await remember('bad', async () => 'ok')).toBe('ok');
  });

  test('a lookup that started before a change does not bring the old answer back', async () => {
    let finish;
    const old = remember('k', () => new Promise((resolve) => { finish = resolve; }));
    await Promise.resolve();
    clearAccountLookups();
    finish('old');
    await old;
    expect(await remember('k', async () => 'new')).toBe('new');
  });

  describe('with the real school records', () => {
    const { resolveTenant } = require('../../../middleware/tenant');
    const Account = require('../../../models/account.model');
    const open = async () => {
      const req = { headers: {}, query: {}, get: (name) => (name === 'x-account-code' ? 'LOOKUPX' : '') };
      const res = { status(code) { this.code = code; return this; }, json() { return this; } };
      let passed = false;
      await resolveTenant(req, res, () => { passed = true; });
      return { passed, code: res.code };
    };

    beforeAll(async () => {
      await waitForMongoConnection();
    });
    beforeEach(async () => {
      await Account.deleteMany({ code: 'LOOKUPX' });
      await Account.create({ name: 'Lookup School', code: 'LOOKUPX', parentAccountId: null, institutionMode: 'school' });
    });
    afterAll(async () => {
      await Account.deleteMany({ code: 'LOOKUPX' });
    });

    test('the second request does not look the school up again', async () => {
      expect((await open()).passed).toBe(true);
      const finds = jest.spyOn(Account, 'findOne');
      expect((await open()).passed).toBe(true);
      expect(finds).not.toHaveBeenCalled();
      finds.mockRestore();
    });

    test('suspending a school takes effect on the very next request', async () => {
      expect((await open()).passed).toBe(true);
      await Account.updateOne({ code: 'LOOKUPX' }, { $set: { workflowState: 'suspended' } });
      const after = await open();
      expect(after).toEqual({ passed: false, code: 403 });
    });
  });
});
