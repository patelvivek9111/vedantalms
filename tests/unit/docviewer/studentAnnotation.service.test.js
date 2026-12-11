const studentAnnotationService = require('../../../services/docviewer/studentAnnotation.service');
const FileAsset = require('../../../models/fileAsset.model');
const Assignment = require('../../../models/Assignment');
const Submission = require('../../../models/Submission');
const assignmentAccess = require('../../../services/assignmentAccess.service');
const convertService = require('../../../services/docviewer/convert.service');
const submissionVersionService = require('../../../services/submissionVersion.service');

jest.mock('../../../models/fileAsset.model');
jest.mock('../../../models/Assignment');
jest.mock('../../../models/Submission');
jest.mock('../../../services/assignmentAccess.service');
jest.mock('../../../services/docviewer/convert.service', () => ({
  isConvertibleAsset: jest.fn(() => true),
}));
jest.mock('../../../services/submissionVersion.service', () => ({
  snapshotSubmission: jest.fn().mockResolvedValue({}),
}));

describe('studentAnnotation.service (DV-6-01 / DV-6-03)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    convertService.isConvertibleAsset.mockReturnValue(true);
  });

  it('DV-6-01: applyStudentAnnotationFields 400 without annotatableAttachmentId', async () => {
    await expect(
      studentAnnotationService.applyStudentAnnotationFields(
        { isStudentAnnotation: true },
        { fileAssets: [] }
      )
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('DV-6-01: applyStudentAnnotationFields succeeds with convertible file', async () => {
    FileAsset.findById.mockReturnValue({
      lean: async () => ({
        _id: '507f1f77bcf86cd7994390aa',
        mimeType: 'application/pdf',
        originalName: 'prompt.pdf',
        isDeleted: false,
      }),
    });

    const data = { fileAssets: [], allowStudentUploads: true, isGradedQuiz: true };
    await studentAnnotationService.applyStudentAnnotationFields(
      {
        isStudentAnnotation: true,
        annotatableAttachmentId: '507f1f77bcf86cd7994390aa',
      },
      data
    );

    expect(data.isStudentAnnotation).toBe(true);
    expect(String(data.annotatableAttachmentId)).toBe('507f1f77bcf86cd7994390aa');
    expect(data.allowStudentUploads).toBe(false);
    expect(data.isGradedQuiz).toBe(false);
  });

  it('DV-6-03: ensureDraftSubmission bumps annotationAttempt after submitted', async () => {
    const student = { _id: '507f1f77bcf86cd799439011', role: 'student' };
    Assignment.findById.mockResolvedValue({
      _id: '507f1f77bcf86cd799439022',
      isStudentAnnotation: true,
      annotatableAttachmentId: '507f1f77bcf86cd799439033',
    });
    assignmentAccess.assertStudentCanSubmitAssignment.mockResolvedValue({});

    const submission = {
      _id: '507f1f77bcf86cd799439044',
      attemptStatus: 'submitted',
      annotationAttempt: 1,
      submittedBy: student._id,
      save: jest.fn(async function save() {
        return this;
      }),
    };
    Submission.findOne.mockResolvedValue(submission);

    const out = await studentAnnotationService.ensureDraftSubmission(
      student,
      '507f1f77bcf86cd799439022'
    );

    expect(submissionVersionService.snapshotSubmission).toHaveBeenCalled();
    expect(submission.annotationAttempt).toBe(2);
    expect(submission.attemptStatus).toBe('in_progress');
    expect(out.annotationAttempt).toBe(2);
  });
});
