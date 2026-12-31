const annotationService = require('../../../services/docviewer/annotation.service');
const sessionService = require('../../../services/docviewer/session.service');
const permissions = require('../../../services/docviewer/permissions.service');
const DocumentAnnotation = require('../../../models/documentAnnotation.model');
const fileAccessService = require('../../../services/fileAccess.service');

jest.mock('../../../services/docviewer/permissions.service', () => ({
  assertCanAnnotate: jest.fn(),
  assertCanReadAnnotations: jest.fn(),
  assertCanComment: jest.fn(),
  canAnnotateAsset: jest.fn().mockResolvedValue(true),
  isStaffRole: jest.fn().mockReturnValue(true),
}));
jest.mock('../../../models/documentAnnotation.model');
jest.mock('../../../models/Submission', () => ({ findById: () => ({ lean: async () => null }) }));
jest.mock('../../../services/fileAccess.service', () => ({
  assertCanAccessFileAsset: jest.fn(),
  resolveCourseContext: jest.fn().mockResolvedValue(null),
}));

describe('docviewer Office annotations (DV-5-02 / DV-5-03)', () => {
  const teacher = { _id: '507f1f77bcf86cd799439011', role: 'teacher', rootAccountId: 'acc1' };
  const officeAssetId = '507f1f77bcf86cd7994390dd';

  beforeEach(() => {
    jest.clearAllMocks();
    sessionService._resetSessionsForTests();
    permissions.assertCanAnnotate.mockResolvedValue({});
    permissions.assertCanReadAnnotations.mockResolvedValue({});
    permissions.canAnnotateAsset.mockResolvedValue(true);
    fileAccessService.assertCanAccessFileAsset.mockResolvedValue({
      asset: {
        _id: officeAssetId,
        originalName: 'essay.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        rootAccountId: teacher.rootAccountId,
        submissionId: '507f1f77bcf86cd799439033',
        uploadedBy: teacher._id,
      },
    });
  });

  it('DV-5-02 creates DocViewer session for DOCX FileAsset', async () => {
    const session = await sessionService.createSession(teacher, {
      fileAssetId: officeAssetId,
      attempt: 1,
    });
    expect(session.converted).toBe(true);
    expect(session.mimeType).toBe('application/pdf');
    expect(session.sourceMimeType).toContain('wordprocessingml');
    expect(session.downloadPath).toContain('download.pdf');
  });

  it('DV-5-03 point+area on converted DOCX persist (BT-229)', async () => {
    const session = await sessionService.createSession(teacher, {
      fileAssetId: officeAssetId,
      submissionId: '507f1f77bcf86cd799439033',
      attempt: 1,
    });

    // annotation.service uses loadSessionAsset — stub via session map already populated;
    // but loadSessionAsset re-checks ACL. Keep mock returning office asset.
    const point = {
      uuid: 'office-point-1',
      type: 'point',
      page: 1,
      color: 'Red',
      geometry: { x: 0.25, y: 0.4 },
      text: '',
      comments: [],
      submission: '507f1f77bcf86cd799439033',
      attempt: 1,
      fileAsset: officeAssetId,
      createdBy: teacher._id,
      toObject() {
        return this;
      },
    };
    const area = {
      uuid: 'office-area-1',
      type: 'area',
      page: 1,
      color: 'Blue',
      geometry: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 },
      text: '',
      comments: [],
      submission: '507f1f77bcf86cd799439033',
      attempt: 1,
      fileAsset: officeAssetId,
      createdBy: teacher._id,
      toObject() {
        return this;
      },
    };

    DocumentAnnotation.create
      .mockResolvedValueOnce(point)
      .mockResolvedValueOnce(area);

    const createdPoint = await annotationService.createAnnotation(teacher, session.id, {
      type: 'point',
      page: 1,
      color: 'Red',
      geometry: { x: 0.25, y: 0.4 },
      uuid: 'office-point-1',
    });
    const createdArea = await annotationService.createAnnotation(teacher, session.id, {
      type: 'area',
      page: 1,
      color: 'Blue',
      geometry: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 },
      uuid: 'office-area-1',
    });

    expect(createdPoint.uuid).toBe('office-point-1');
    expect(createdArea.uuid).toBe('office-area-1');
    expect(DocumentAnnotation.create).toHaveBeenCalledWith(
      expect.objectContaining({ fileAsset: officeAssetId, type: 'point' })
    );

    DocumentAnnotation.find.mockReturnValue({
      sort: () => ({ lean: async () => [point, area] }),
    });
    const list = await annotationService.listAnnotations(teacher, session.id);
    expect(list.map((a) => a.uuid).sort()).toEqual(['office-area-1', 'office-point-1']);
  });
});
