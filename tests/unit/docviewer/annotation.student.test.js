const annotationService = require('../../../services/docviewer/annotation.service');
const sessionService = require('../../../services/docviewer/session.service');
const permissions = require('../../../services/docviewer/permissions.service');
const DocumentAnnotation = require('../../../models/documentAnnotation.model');

jest.mock('../../../services/docviewer/session.service');
jest.mock('../../../services/docviewer/permissions.service');
jest.mock('../../../models/documentAnnotation.model');
jest.mock('../../../models/Submission', () => ({ findById: jest.fn() }));
jest.mock('../../../models/Assignment', () => ({ findById: jest.fn() }));
const Submission = require('../../../models/Submission');
const Assignment = require('../../../models/Assignment');

const workIs = (submission) => {
  Submission.findById.mockReturnValue({ lean: async () => ({ assignment: 'a1', ...submission }) });
  Assignment.findById.mockReturnValue({ select: () => ({ lean: async () => ({ gradeReleaseMode: 'manual' }) }) });
};

describe('docviewer student annotation access (DV-3-03 / DV-3-04)', () => {
  const student = { _id: '507f1f77bcf86cd7994390aa', role: 'student', rootAccountId: 'acc1' };
  const session = {
    id: 'sess-stu',
    userId: String(student._id),
    fileAssetId: '507f1f77bcf86cd799439022',
    submissionId: '507f1f77bcf86cd799439033',
    attempt: 1,
    enableAnnotations: false,
    rootAccountId: 'acc1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    sessionService.loadSessionAsset.mockResolvedValue({
      session,
      asset: { _id: session.fileAssetId },
    });
  });

  it("a student sees the teacher's marks only once the grade is released", async () => {
    permissions.assertCanReadAnnotations.mockResolvedValue({});
    const mark = (uuid, createdBy) => ({ uuid, createdBy, type: 'point', page: 1, geometry: {}, comments: [], attempt: 1 });
    DocumentAnnotation.find.mockReturnValue({
      sort: () => ({ lean: async () => [mark('teacher', 'kavita'), mark('mine', student._id)] }),
    });

    workIs({ grade: 7 });
    expect((await annotationService.listAnnotations(student, 'sess-stu')).map((a) => a.uuid)).toEqual(['mine']);

    workIs({ grade: 7, gradesReleasedAt: new Date() });
    expect(await annotationService.listAnnotations(student, 'sess-stu')).toHaveLength(2);

    workIs({ grade: 7 });
    expect(await annotationService.listAnnotations({ ...student, role: 'teacher' }, 'sess-stu')).toHaveLength(2);
  });

  it('DV-3-03: student can list annotations for own submission', async () => {
    workIs({ grade: 7, gradesReleasedAt: new Date() });
    permissions.assertCanReadAnnotations.mockResolvedValue({});
    DocumentAnnotation.find.mockReturnValue({
      sort: () => ({
        lean: async () => [
          {
            uuid: 'mark-1',
            type: 'point',
            page: 1,
            color: 'Red',
            geometry: { x: 0.2, y: 0.3 },
            comments: [],
            attempt: 1,
          },
        ],
      }),
    });

    const list = await annotationService.listAnnotations(student, 'sess-stu');
    expect(permissions.assertCanReadAnnotations).toHaveBeenCalled();
    expect(list[0].uuid).toBe('mark-1');
  });

  it('DV-3-04: student cannot create / update / delete', async () => {
    const denied = Object.assign(new Error('Not allowed to annotate this document'), {
      statusCode: 403,
    });
    permissions.assertCanAnnotate.mockRejectedValue(denied);

    await expect(
      annotationService.createAnnotation(student, 'sess-stu', {
        type: 'point',
        page: 1,
        geometry: { x: 0.1, y: 0.1 },
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      annotationService.updateAnnotation(student, 'sess-stu', 'mark-1', { color: 'Blue' })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      annotationService.softDeleteAnnotation(student, 'sess-stu', 'mark-1')
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
