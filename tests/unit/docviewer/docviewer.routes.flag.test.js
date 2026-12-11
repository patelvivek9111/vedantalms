const express = require('express');
const request = require('supertest');

jest.mock('../../../middleware/auth', () => ({
  protect: (req, _res, next) => {
    req.user = {
      _id: '507f1f77bcf86cd799439011',
      role: 'teacher',
      rootAccountId: '507f1f77bcf86cd7994390aa',
    };
    next();
  },
}));

jest.mock('../../../services/fileAccess.service', () => ({
  assertCanAccessFileAsset: jest.fn(),
}));

const { isDocViewerAnnotationsEnabled } = require('../../../services/docviewer/flags.service');

describe('docviewer routes flag gate (DV-0-02)', () => {
  const original = process.env.DOCVIEWER_ANNOTATIONS_ENABLED;
  let app;

  beforeEach(() => {
    jest.resetModules();
    process.env.DOCVIEWER_ANNOTATIONS_ENABLED = 'false';
    // Re-require after env set so middleware reads current flag at request time
    // (flags.service reads process.env per call — OK)
    const router = require('../../../routes/docviewer.routes');
    app = express();
    app.use(express.json());
    app.use('/api/docviewer', router);
  });

  afterEach(() => {
    if (original === undefined) delete process.env.DOCVIEWER_ANNOTATIONS_ENABLED;
    else process.env.DOCVIEWER_ANNOTATIONS_ENABLED = original;
  });

  it('returns 403 when DocViewer flag is off', async () => {
    expect(isDocViewerAnnotationsEnabled()).toBe(false);
    const res = await request(app).post('/api/docviewer/sessions').send({
      fileAssetId: '507f1f77bcf86cd799439022',
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('DOCVIEWER_DISABLED');
  });
});
