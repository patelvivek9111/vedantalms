const express = require('express');
const request = require('supertest');
const { hideServerErrors, GENERIC_MESSAGE } = require('../../../middleware/hideServerErrors');

const buildApp = () => {
  const app = express();
  app.use((req, _res, next) => {
    req.requestId = 'req-123';
    next();
  });
  app.use(hideServerErrors);
  app.get('/leak', (_req, res) => res.status(500).json({ message: 'E11000 duplicate key collection: lms.users' }));
  app.get('/leak-success', (_req, res) =>
    res.status(500).json({ success: false, error: 'ENOENT /srv/app/uploads/x.pdf', details: 'stack...' }));
  app.get('/bad-request', (_req, res) => res.status(400).json({ message: 'Title is required' }));
  app.get('/maintenance', (_req, res) => res.status(503).json({ message: 'Down for maintenance' }));
  app.get('/ok', (_req, res) => res.json({ ok: true }));
  return app;
};

describe('middleware/hideServerErrors', () => {
  const prev = { ...process.env };
  let errSpy;

  beforeEach(() => {
    errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env.EXPOSE_ERROR_DETAILS;
    delete process.env.HIDE_ERROR_DETAILS;
  });

  afterEach(() => {
    errSpy.mockRestore();
    process.env = { ...prev };
  });

  describe('in production', () => {
    beforeEach(() => {
      process.env.NODE_ENV = 'production';
    });

    test('replaces a 500 message and logs the original with the request id', async () => {
      const res = await request(buildApp()).get('/leak');
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ message: GENERIC_MESSAGE, requestId: 'req-123' });
      expect(errSpy.mock.calls[0][1]).toContain('E11000 duplicate key');
      expect(errSpy.mock.calls[0][1]).toContain('req-123');
    });

    test('keeps the success/error shape but drops details', async () => {
      const res = await request(buildApp()).get('/leak-success');
      expect(res.body).toEqual({ success: false, error: GENERIC_MESSAGE, message: GENERIC_MESSAGE, requestId: 'req-123' });
      expect(JSON.stringify(res.body)).not.toContain('ENOENT');
    });

    test('leaves 4xx, 503 and success bodies untouched', async () => {
      const app = buildApp();
      expect((await request(app).get('/bad-request')).body).toEqual({ message: 'Title is required' });
      expect((await request(app).get('/maintenance')).body).toEqual({ message: 'Down for maintenance' });
      expect((await request(app).get('/ok')).body).toEqual({ ok: true });
    });

    test('EXPOSE_ERROR_DETAILS=true turns it off', async () => {
      process.env.EXPOSE_ERROR_DETAILS = 'true';
      const res = await request(buildApp()).get('/leak');
      expect(res.body.message).toContain('E11000');
    });
  });

  test('is off in development and tests', async () => {
    process.env.NODE_ENV = 'development';
    const res = await request(buildApp()).get('/leak');
    expect(res.body.message).toContain('E11000');
  });
});
