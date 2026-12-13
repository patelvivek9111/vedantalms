// Signed-out tokens must be refused by the socket and maintenance-mode entry points,
// and a failed revocation lookup must refuse too (fail closed).
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

jest.mock('../../../models/user.model', () => ({ findById: jest.fn() }));
jest.mock('../../../services/tokenRevocation.service', () => ({
  isTokenRevoked: jest.fn(),
  hashToken: jest.fn((t) => `hash:${t}`),
}));
jest.mock('../../../services/securityPolicy.service', () => ({
  getSecurityPolicy: jest.fn(() => ({ maintenanceMode: true })),
}));

const User = require('../../../models/user.model');
const { isTokenRevoked } = require('../../../services/tokenRevocation.service');
const { authenticateSocket } = require('../../../utils/socketAuth');
const maintenanceMode = require('../../../middleware/maintenanceMode');

const SECRET = crypto.randomBytes(32).toString('hex');
const sign = (payload) => jwt.sign(payload, SECRET, { expiresIn: '10m' });
const activeUser = (role) => ({ _id: 'u1', role, accountStatus: 'active', tokenVersion: 0 });
const mockUser = (user) => User.findById.mockReturnValue({ select: () => Promise.resolve(user) });

const prevEnv = { ...process.env };
beforeEach(() => {
  jest.clearAllMocks();
  process.env.JWT_SECRET = SECRET;
  isTokenRevoked.mockResolvedValue(false);
});
afterAll(() => {
  process.env = prevEnv;
});

describe('socket authentication', () => {
  const connect = async (token) => {
    const socket = { handshake: { auth: { token } } };
    const next = jest.fn();
    await authenticateSocket(socket, next);
    return { socket, err: next.mock.calls[0][0] };
  };

  test('accepts a current token and tags the socket with its hash and user', async () => {
    mockUser(activeUser('student'));
    const token = sign({ id: 'u1', role: 'student', tv: 0 });
    const { socket, err } = await connect(token);
    expect(err).toBeUndefined();
    expect(socket.data).toEqual({ tokenHash: `hash:${token}`, userId: 'u1' });
  });

  test('refuses a signed-out token', async () => {
    mockUser(activeUser('student'));
    isTokenRevoked.mockResolvedValue(true);
    const { err } = await connect(sign({ id: 'u1', role: 'student', tv: 0 }));
    expect(err).toBeInstanceOf(Error);
    expect(User.findById).not.toHaveBeenCalled();
  });

  test('refuses when the revocation lookup fails', async () => {
    mockUser(activeUser('student'));
    isTokenRevoked.mockRejectedValue(new Error('db down'));
    const { err } = await connect(sign({ id: 'u1', role: 'student', tv: 0 }));
    expect(err).toBeInstanceOf(Error);
  });
});

describe('maintenance mode admin bypass', () => {
  const call = async (token) => {
    const req = { method: 'GET', path: '/api/courses', headers: { authorization: `Bearer ${token}` }, cookies: {} };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    const next = jest.fn();
    await maintenanceMode(req, res, next);
    return { res, next };
  };

  test('lets a current admin through', async () => {
    mockUser(activeUser('admin'));
    const { next } = await call(sign({ id: 'u1', role: 'admin', tv: 0 }));
    expect(next).toHaveBeenCalled();
  });

  test('blocks a signed-out admin token', async () => {
    mockUser(activeUser('admin'));
    isTokenRevoked.mockResolvedValue(true);
    const { res, next } = await call(sign({ id: 'u1', role: 'admin', tv: 0 }));
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });

  test('blocks when the revocation lookup fails', async () => {
    mockUser(activeUser('admin'));
    isTokenRevoked.mockRejectedValue(new Error('db down'));
    const { res, next } = await call(sign({ id: 'u1', role: 'admin', tv: 0 }));
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });
});
