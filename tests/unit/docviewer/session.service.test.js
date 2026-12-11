const sessionService = require('../../../services/docviewer/session.service');
const fileAccessService = require('../../../services/fileAccess.service');

jest.mock('../../../services/fileAccess.service', () => ({
  assertCanAccessFileAsset: jest.fn(),
  resolveCourseContext: jest.fn().mockResolvedValue(null),
}));

describe('docviewer session.service (DV-1-03 / DV-1-04)', () => {
  const user = {
    _id: '507f1f77bcf86cd799439011',
    role: 'teacher',
    rootAccountId: '507f1f77bcf86cd7994390aa',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    sessionService._resetSessionsForTests();
  });

  it('creates a session when user can access a PDF FileAsset', async () => {
    fileAccessService.assertCanAccessFileAsset.mockResolvedValue({
      asset: {
        _id: '507f1f77bcf86cd799439022',
        originalName: 'essay.pdf',
        mimeType: 'application/pdf',
        rootAccountId: user.rootAccountId,
        submissionId: null,
        uploadedBy: user._id,
      },
    });

    const session = await sessionService.createSession(user, {
      fileAssetId: '507f1f77bcf86cd799439022',
      attempt: 2,
    });

    expect(session.id).toBeTruthy();
    expect(session.fileAssetId).toBe('507f1f77bcf86cd799439022');
    expect(session.attempt).toBe(2);
    expect(session.enableAnnotations).toBe(true);
    expect(session.documentPath).toContain(session.id);
  });

  it('requires fileAssetId', async () => {
    await expect(sessionService.createSession(user, {})).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('accepts Office assets (Phase 5) and rejects non-convertible types', async () => {
    fileAccessService.assertCanAccessFileAsset.mockResolvedValue({
      asset: {
        _id: '507f1f77bcf86cd799439033',
        originalName: 'notes.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        rootAccountId: user.rootAccountId,
      },
    });

    const officeSession = await sessionService.createSession(user, {
      fileAssetId: '507f1f77bcf86cd799439033',
    });
    expect(officeSession.converted).toBe(true);

    fileAccessService.assertCanAccessFileAsset.mockResolvedValue({
      asset: {
        _id: '507f1f77bcf86cd799439044',
        originalName: 'photo.png',
        mimeType: 'image/png',
        rootAccountId: user.rootAccountId,
      },
    });
    await expect(
      sessionService.createSession(user, { fileAssetId: '507f1f77bcf86cd799439044' })
    ).rejects.toMatchObject({ statusCode: 415 });
  });


  it('propagates ACL denial (cross-tenant / no access)', async () => {
    const err = new Error('File belongs to a different institution');
    err.statusCode = 403;
    fileAccessService.assertCanAccessFileAsset.mockRejectedValue(err);

    await expect(
      sessionService.createSession(user, { fileAssetId: '507f1f77bcf86cd799439044' })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('forbids another user from reading the session', async () => {
    fileAccessService.assertCanAccessFileAsset.mockResolvedValue({
      asset: {
        _id: '507f1f77bcf86cd799439022',
        originalName: 'essay.pdf',
        mimeType: 'application/pdf',
        rootAccountId: user.rootAccountId,
        uploadedBy: user._id,
      },
    });
    const session = await sessionService.createSession(user, {
      fileAssetId: '507f1f77bcf86cd799439022',
    });

    await expect(
      sessionService.getSession(
        { _id: '507f1f77bcf86cd799439099', role: 'teacher' },
        session.id
      )
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
