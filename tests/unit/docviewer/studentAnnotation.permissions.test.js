const permissions = require('../../../services/docviewer/permissions.service');
const Assignment = require('../../../models/Assignment');
const Submission = require('../../../models/Submission');

jest.mock('../../../models/Assignment');
jest.mock('../../../models/Submission');
jest.mock('../../../services/fileAccess.service', () => ({
  assertCanAccessFileAsset: jest.fn(),
  resolveCourseContext: jest.fn().mockResolvedValue(null),
}));

describe('student annotation permissions (DV-6-02)', () => {
  const student = { _id: '507f1f77bcf86cd7994390aa', role: 'student' };
  const asset = { _id: '507f1f77bcf86cd7994390bb', uploadedBy: 'teacher1' };
  const submissionId = '507f1f77bcf86cd7994390cc';
  const assignmentId = '507f1f77bcf86cd7994390dd';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('DV-6-02: student canAnnotateAsset on annotatable file with owned submission', async () => {
    Assignment.findOne.mockReturnValue({
      select: () => ({
        lean: async () => ({
          _id: assignmentId,
          isStudentAnnotation: true,
          annotatableAttachmentId: asset._id,
        }),
      }),
    });
    Submission.findById.mockReturnValue({
      select: () => ({
        lean: async () => ({
          student: student._id,
          assignment: assignmentId,
        }),
      }),
    });

    const allowed = await permissions.canAnnotateAsset(student, asset, null, { submissionId });
    expect(allowed).toBe(true);
  });

  it('handed-in work is read-only for the student', async () => {
    Assignment.findOne.mockReturnValue({ select: () => ({ lean: async () => ({ _id: assignmentId }) }) });
    Submission.findById.mockReturnValue({
      select: () => ({
        lean: async () => ({ student: student._id, assignment: assignmentId, attemptStatus: 'submitted' }),
      }),
    });
    expect(await permissions.canAnnotateAsset(student, asset, null, { submissionId })).toBe(false);
  });

  it('DV-6-02: student cannot annotate without matching assignment/submission', async () => {
    Assignment.findOne.mockReturnValue({
      select: () => ({
        lean: async () => null,
      }),
    });
    const denied = await permissions.canAnnotateAsset(student, asset, null, { submissionId });
    expect(denied).toBe(false);
  });
});
