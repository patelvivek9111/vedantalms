const express = require('express');
const request = require('supertest');

jest.mock('jsonwebtoken', () => ({
  verify: jest.fn()
}));

jest.mock('../../../models/user.model', () => ({
  findById: jest.fn()
}));

jest.mock('../../../services/tokenRevocation.service', () => ({
  isTokenRevoked: jest.fn().mockResolvedValue(false)
}));

const jwt = require('jsonwebtoken');
const { isTokenRevoked } = require('../../../services/tokenRevocation.service');
const User = require('../../../models/user.model');
const { protect, authorize } = require('../../../middleware/auth');

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('middleware/auth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    isTokenRevoked.mockResolvedValue(false);
    process.env.JWT_SECRET = 'test-secret-key-for-jwt';
  });

  test('protect returns 401 when token is missing', async () => {
    const req = { headers: {} };
    const res = createRes();
    const next = jest.fn();

    await protect(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('protect returns 401 when token verification fails', async () => {
    jwt.verify.mockImplementation(() => {
      const err = new Error('invalid signature');
      err.name = 'JsonWebTokenError';
      throw err;
    });

    const req = { headers: { authorization: 'Bearer invalid' } };
    const res = createRes();
    const next = jest.fn();

    await protect(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('protect attaches user and calls next on valid token', async () => {
    const fakeUser = { _id: 'u1', role: 'student' };
    jwt.verify.mockReturnValue({ id: 'u1' });
    User.findById.mockResolvedValue(fakeUser);

    const req = { headers: { authorization: 'Bearer valid' } };
    const res = createRes();
    const next = jest.fn();

    await protect(req, res, next);

    expect(req.user).toEqual(fakeUser);
    expect(next).toHaveBeenCalled();
  });

  test('protect returns 401 for an expired token', async () => {
    jwt.verify.mockImplementation(() => {
      const err = new Error('jwt expired');
      err.name = 'TokenExpiredError';
      throw err;
    });

    const req = { headers: { authorization: 'Bearer old' } };
    const res = createRes();
    const next = jest.fn();

    await protect(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('protect returns 503, not 401, when the user lookup fails', async () => {
    jwt.verify.mockReturnValue({ id: 'u1' });
    User.findById.mockRejectedValue(new Error('connection pool closed'));
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const req = { headers: { authorization: 'Bearer valid' } };
    const res = createRes();
    const next = jest.fn();

    await protect(req, res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  test('protect does not turn an error from a later handler into a 401', async () => {
    jwt.verify.mockReturnValue({ id: 'u1' });
    User.findById.mockResolvedValue({ _id: 'u1', role: 'student' });

    const req = { headers: { authorization: 'Bearer valid' } };
    const res = createRes();
    const bug = new Error('handler bug');
    const next = jest.fn().mockImplementationOnce(() => {
      throw bug;
    });

    await expect(protect(req, res, next)).resolves.not.toThrow();
    expect(res.status).not.toHaveBeenCalled();
    expect(next).toHaveBeenLastCalledWith(bug);
  });

  test('protect returns 401 for a token that was signed out', async () => {
    jwt.verify.mockReturnValue({ id: 'u1' });
    isTokenRevoked.mockResolvedValue(true);
    User.findById.mockResolvedValue({ _id: 'u1', role: 'student' });

    const req = { headers: { authorization: 'Bearer revoked' } };
    const res = createRes();
    const next = jest.fn();

    await protect(req, res, next);

    expect(isTokenRevoked).toHaveBeenCalledWith('revoked');
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('protect fails closed with 503 when the revocation lookup is unavailable', async () => {
    jwt.verify.mockReturnValue({ id: 'u1' });
    isTokenRevoked.mockRejectedValue(new Error('db down'));
    User.findById.mockResolvedValue({ _id: 'u1', role: 'student' });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const req = { headers: { authorization: 'Bearer valid' } };
    const res = createRes();
    const next = jest.fn();

    await protect(req, res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  test('authorize enforces role matrix on routes', async () => {
    const app = express();
    app.use(express.json());

    app.get('/admin-only', (req, _res, next) => {
      req.user = { _id: '1', role: 'teacher' };
      next();
    }, authorize('admin'), (_req, res) => res.status(200).json({ ok: true }));

    app.get('/teacher-or-admin', (req, _res, next) => {
      req.user = { _id: '2', role: 'teacher' };
      next();
    }, authorize(['teacher', 'admin']), (_req, res) => res.status(200).json({ ok: true }));

    app.get('/student-only', (req, _res, next) => {
      req.user = { _id: '3', role: 'student' };
      next();
    }, authorize('student'), (_req, res) => res.status(200).json({ ok: true }));

    const adminDenied = await request(app).get('/admin-only');
    const teacherAllowed = await request(app).get('/teacher-or-admin');
    const studentAllowed = await request(app).get('/student-only');

    expect(adminDenied.status).toBe(403);
    expect(teacherAllowed.status).toBe(200);
    expect(studentAllowed.status).toBe(200);
  });
});

