/**
 * Lightweight tenant middleware checks for Canvas-style marketing portal + account code.
 */
const mongoose = require('mongoose');

jest.mock('../../../models/account.model', () => ({
  findOne: jest.fn(),
  findById: jest.fn(),
}));
jest.mock('../../../models/accountDomain.model', () => ({
  normalizeHost: (raw) => {
    if (!raw) return '';
    let host = String(raw).trim().toLowerCase();
    host = host.replace(/^https?:\/\//, '');
    host = host.split('/')[0].split(':')[0];
    if (host.startsWith('www.')) host = host.slice(4);
    return host;
  },
  findOne: jest.fn(),
}));
jest.mock('../../../services/tenancy/ensureDefaultRootAccount.service', () => ({
  ensureDefaultRootAccount: jest.fn(async () => ({ _id: 'default-root' })),
}));
jest.mock('../../../services/tenancy/institutionDirectory.service', () => {
  const actual = jest.requireActual('../../../services/tenancy/institutionDirectory.service');
  return {
    ...actual,
    findRootAccountByCode: jest.fn(),
    isMarketingHost: jest.fn((host) => {
      const h = String(host || '').toLowerCase();
      return h === 'localhost' || h === '127.0.0.1';
    }),
  };
});

const Account = require('../../../models/account.model');
const AccountDomain = require('../../../models/accountDomain.model');
const {
  findRootAccountByCode,
} = require('../../../services/tenancy/institutionDirectory.service');
const { resolveTenant } = require('../../../middleware/tenant');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('resolveTenant marketing portal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('marks localhost as marketing portal when no school is selected', async () => {
    const req = {
      get: (name) => (name === 'host' ? 'localhost' : undefined),
      query: {},
    };
    const res = mockRes();
    const next = jest.fn();

    Account.findById.mockResolvedValue({ _id: 'default-root', code: 'DEFAULT', name: 'MySL8TE' });

    await resolveTenant(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(req.isMarketingPortal).toBe(true);
    expect(req.tenantResolvedVia).toBe('marketing');
  });

  it('resolves ?account=CODE on marketing host as a school tenant', async () => {
    const lincoln = {
      _id: new mongoose.Types.ObjectId(),
      code: 'LINCOLN',
      name: 'Lincoln High',
      workflowState: 'active',
      parentAccountId: null,
    };
    findRootAccountByCode.mockResolvedValue(lincoln);

    const req = {
      get: (name) => (name === 'host' ? 'localhost' : undefined),
      query: { account: 'LINCOLN' },
    };
    const res = mockRes();
    const next = jest.fn();

    await resolveTenant(req, res, next);

    expect(findRootAccountByCode).toHaveBeenCalledWith('LINCOLN');
    expect(next).toHaveBeenCalled();
    expect(req.isMarketingPortal).toBe(false);
    expect(req.tenantResolvedVia).toBe('accountCode');
    expect(String(req.rootAccountId)).toBe(String(lincoln._id));
  });

  it('resolves dedicated school hosts via AccountDomain', async () => {
    const lincolnId = new mongoose.Types.ObjectId();
    AccountDomain.findOne.mockResolvedValue({
      lean: undefined,
      rootAccountId: lincolnId,
      host: 'lincoln.localhost',
    });
    // findOne returns lean() in real code — mock accordingly
    AccountDomain.findOne.mockReturnValue({
      lean: () => Promise.resolve({ rootAccountId: lincolnId, host: 'lincoln.localhost' }),
    });
    Account.findOne.mockResolvedValue({
      _id: lincolnId,
      code: 'LINCOLN',
      workflowState: 'active',
    });

    const req = {
      get: (name) => (name === 'host' ? 'lincoln.localhost' : undefined),
      query: {},
    };
    const res = mockRes();
    const next = jest.fn();

    await resolveTenant(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(req.isMarketingPortal).toBe(false);
    expect(req.tenantResolvedVia).toBe('host');
  });
});
