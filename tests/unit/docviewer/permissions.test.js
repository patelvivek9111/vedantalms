const {
  canAnnotateAsset,
  assertCanReadAnnotations,
} = require('../../../services/docviewer/permissions.service');

jest.mock('../../../services/fileAccess.service', () => ({
  assertCanAccessFileAsset: jest.fn(),
  resolveCourseContext: jest.fn(),
  isOwnOrTeamSubmission: async (user, sub) => String(sub.student) === String(user._id),
}));

jest.mock('../../../models/Submission', () => ({
  findById: jest.fn(),
}));

jest.mock('../../../middleware/academicPermissions', () => ({
  ADMIN_ROLES: new Set(['admin']),
  isCourseGradingStaff: jest.fn((user, course) => {
    if (!user || !course) return false;
    return user.role === 'teacher' && course._id === 'course1';
  }),
}));

const fileAccessService = require('../../../services/fileAccess.service');
const Submission = require('../../../models/Submission');

describe('docviewer permissions (DV-2-05 / DV-2-06)', () => {
  const asset = { _id: 'file1', uploadedBy: 'teacher1' };

  it('allows admin to annotate', async () => {
    expect(
      await canAnnotateAsset({ _id: 'a1', role: 'admin' }, asset, null)
    ).toBe(true);
  });

  it('denies student annotate even with course', async () => {
    expect(
      await canAnnotateAsset({ _id: 's1', role: 'student' }, asset, { _id: 'course1' })
    ).toBe(false);
  });

  it('allows course grading staff to annotate', async () => {
    expect(
      await canAnnotateAsset({ _id: 't1', role: 'teacher' }, asset, { _id: 'course1' })
    ).toBe(true);
  });

  it('peer student cannot read another submission annotations', async () => {
    fileAccessService.assertCanAccessFileAsset.mockResolvedValue({
      asset,
      course: { _id: 'course1' },
    });
    fileAccessService.resolveCourseContext.mockResolvedValue({ _id: 'course1' });
    Submission.findById.mockReturnValue({
      select: () => ({ lean: async () => ({ student: 'studentA' }) }),
    });

    await expect(
      assertCanReadAnnotations(
        { _id: 'studentB', role: 'student' },
        'file1',
        { submissionId: 'subA' }
      )
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('owning student can read own submission annotations', async () => {
    fileAccessService.assertCanAccessFileAsset.mockResolvedValue({
      asset,
      course: { _id: 'course1' },
    });
    fileAccessService.resolveCourseContext.mockResolvedValue({ _id: 'course1' });
    Submission.findById.mockReturnValue({
      select: () => ({ lean: async () => ({ student: 'studentA' }) }),
    });

    const result = await assertCanReadAnnotations(
      { _id: 'studentA', role: 'student' },
      'file1',
      { submissionId: 'subA' }
    );
    expect(result.asset).toBe(asset);
  });
});
