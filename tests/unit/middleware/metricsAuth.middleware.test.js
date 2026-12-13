const crypto = require('crypto');
const jwt = require('jsonwebtoken');

jest.mock('../../../models/user.model', () => ({ findById: jest.fn() }));
jest.mock('../../../services/tokenRevocation.service', () => ({
  isTokenRevoked: jest.fn().mockResolvedValue(false)
}));
const User = require('../../../models/user.model');
const { isTokenRevoked } = require('../../../services/tokenRevocation.service');
const { metricsAuth } = require('../../../middleware/metricsAuth');

// Random per run (no hardcoded secrets in the repo).
const SECRET = crypto.randomBytes(32).toString('hex');
const OTHER_SECRET = crypto.randomBytes(32).toString('hex');
const METRICS_TOKEN = crypto.randomBytes(16).toString('hex');

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
};

const mockUser = (user) => {
  User.findById.mockReturnValue({ select: () => ({ lean: () => Promise.resolve(user) }) });
};

const sign = (payload) => jwt.sign(payload, SECRET);

describe('middleware/metricsAuth', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    isTokenRevoked.mockResolvedValue(false);
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = SECRET;
    process.env.METRICS_TOKEN = METRICS_TOKEN;
  });

  afterAll(() => {
    process.env = prevEnv;
  });

  const run = async (headers) => {
    const req = { headers, cookies: {} };
    const res = createRes();
    const next = jest.fn();
    await metricsAuth(req, res, next);
    return { res, next };
  };

  test('allows everything outside production', async () => {
    process.env.NODE_ENV = 'development';
    const { next } = await run({});
    expect(next).toHaveBeenCalled();
  });

  test('accepts the METRICS_TOKEN bearer without a database lookup', async () => {
    const { next } = await run({ authorization: `Bearer ${METRICS_TOKEN}` });
    expect(next).toHaveBeenCalled();
    expect(User.findById).not.toHaveBeenCalled();
  });

  test('rejects a request with no token', async () => {
    const { res, next } = await run({});
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test.each(['admin', 'platform_admin'])('accepts a current %s', async (role) => {
    mockUser({ role, accountStatus: 'active', tokenVersion: 2 });
    const { next } = await run({ authorization: `Bearer ${sign({ id: 'u1', role, tv: 2 })}` });
    expect(next).toHaveBeenCalled();
  });

  test('rejects an admin token after the session was revoked (tokenVersion bumped)', async () => {
    mockUser({ role: 'admin', accountStatus: 'active', tokenVersion: 3 });
    const { res, next } = await run({ authorization: `Bearer ${sign({ id: 'u1', role: 'admin', tv: 2 })}` });
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects a token whose user was demoted, even if the token still says admin', async () => {
    mockUser({ role: 'teacher', accountStatus: 'active', tokenVersion: 0 });
    const { res } = await run({ authorization: `Bearer ${sign({ id: 'u1', role: 'admin', tv: 0 })}` });
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('rejects a suspended admin', async () => {
    mockUser({ role: 'admin', accountStatus: 'suspended', tokenVersion: 0 });
    const { res } = await run({ authorization: `Bearer ${sign({ id: 'u1', role: 'admin', tv: 0 })}` });
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('rejects a deleted user', async () => {
    mockUser(null);
    const { res } = await run({ authorization: `Bearer ${sign({ id: 'u1', role: 'admin', tv: 0 })}` });
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('rejects when the database lookup fails, without throwing', async () => {
    User.findById.mockImplementation(() => {
      throw new Error('db down');
    });
    const { res } = await run({ authorization: `Bearer ${sign({ id: 'u1', role: 'admin', tv: 0 })}` });
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('rejects an admin token that was signed out', async () => {
    mockUser({ role: 'admin', accountStatus: 'active', tokenVersion: 0 });
    isTokenRevoked.mockResolvedValue(true);
    const { res, next } = await run({ authorization: `Bearer ${sign({ id: 'u1', role: 'admin', tv: 0 })}` });
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects when the revocation lookup fails', async () => {
    mockUser({ role: 'admin', accountStatus: 'active', tokenVersion: 0 });
    isTokenRevoked.mockRejectedValue(new Error('db down'));
    const { res, next } = await run({ authorization: `Bearer ${sign({ id: 'u1', role: 'admin', tv: 0 })}` });
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects a bad signature', async () => {
    const { res } = await run({ authorization: `Bearer ${jwt.sign({ id: 'u1', role: 'admin' }, OTHER_SECRET)}` });
    expect(res.status).toHaveBeenCalledWith(401);
    expect(User.findById).not.toHaveBeenCalled();
  });
});
