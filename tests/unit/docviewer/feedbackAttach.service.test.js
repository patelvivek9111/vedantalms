jest.mock('../../../services/docviewer/export.service', () => ({
  buildAnnotatedPdf: jest.fn(),
}));
jest.mock('../../../services/docviewer/session.service', () => ({
  loadSessionAsset: jest.fn(),
}));
jest.mock('../../../services/fileAsset.service', () => ({
  createFileAsset: jest.fn(),
  serializeFileAsset: jest.fn((a, userId) => ({
    fileAssetId: String(a._id),
    originalName: a.originalName,
    mimeType: a.mimeType,
    size: a.size,
    category: a.category,
    url: `/api/files/${a._id}/download`,
    path: `/api/files/${a._id}/download`,
    userId,
  })),
  buildDownloadPath: (id) => `/api/files/${id}/download`,
}));
jest.mock('../../../services/fileLifecycle.service', () => ({
  resolveCourseForAssignment: jest.fn(),
  assertCourseFilesMutable: jest.fn(),
}));
jest.mock('../../../middleware/academicPermissions', () => ({
  isCourseGradingStaff: jest.fn(() => true),
  ADMIN_ROLES: new Set(['admin']),
}));
jest.mock('../../../models/Submission', () => {
  const save = jest.fn();
  function Submission(doc) {
    Object.assign(this, doc);
    this.save = save;
  }
  Submission.findById = jest.fn();
  Submission.__save = save;
  return Submission;
});

const exportService = require('../../../services/docviewer/export.service');
const sessionService = require('../../../services/docviewer/session.service');
const fileAssetService = require('../../../services/fileAsset.service');
const { resolveCourseForAssignment } = require('../../../services/fileLifecycle.service');
const Submission = require('../../../models/Submission');
const {
  attachAnnotatedPdfToFeedback,
} = require('../../../services/docviewer/feedbackAttach.service');

describe('feedbackAttach.service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects students', async () => {
    await expect(
      attachAnnotatedPdfToFeedback({ _id: 'u1', role: 'student' }, 'sess-1')
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('attaches annotated PDF to submission feedback files', async () => {
    const teacher = { _id: 't1', role: 'teacher' };
    sessionService.loadSessionAsset.mockResolvedValue({
      session: {
        id: 'sess-1',
        submissionId: 'sub-1',
        fileAssetId: 'fa-src',
        originalName: 'essay.pdf',
      },
      asset: { _id: 'fa-src' },
    });
    exportService.buildAnnotatedPdf.mockResolvedValue({
      buffer: Buffer.from('%PDF-annotated'),
      filename: 'essay-annotated.pdf',
      contentType: 'application/pdf',
    });

    const submission = new Submission({
      _id: 'sub-1',
      assignment: 'asg-1',
      teacherFeedbackFileAssets: ['old-fa'],
      teacherFeedbackFiles: ['/api/files/old-fa/download'],
    });
    Submission.findById.mockResolvedValue(submission);
    resolveCourseForAssignment.mockResolvedValue({ _id: 'course-1' });
    fileAssetService.createFileAsset.mockResolvedValue({
      _id: 'new-fa',
      originalName: 'essay-annotated.pdf',
      mimeType: 'application/pdf',
      size: 14,
      category: 'feedback',
    });

    const result = await attachAnnotatedPdfToFeedback(teacher, 'sess-1', { ip: '1.1.1.1' });

    expect(fileAssetService.createFileAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'feedback',
        uploadedBy: teacher,
        submissionId: 'sub-1',
      })
    );
    expect(submission.teacherFeedbackFileAssets.map(String)).toEqual(['old-fa', 'new-fa']);
    expect(Submission.__save).toHaveBeenCalled();
    expect(result.fileAsset.fileAssetId).toBe('new-fa');
    expect(result.teacherFeedbackFileAssetIds).toEqual(['old-fa', 'new-fa']);
  });
});
