const annotationService = require('../../../services/docviewer/annotation.service');
const sessionService = require('../../../services/docviewer/session.service');
const permissions = require('../../../services/docviewer/permissions.service');
const DocumentAnnotation = require('../../../models/documentAnnotation.model');

jest.mock('../../../services/docviewer/session.service');
jest.mock('../../../services/docviewer/permissions.service');
jest.mock('../../../models/documentAnnotation.model');
jest.mock('../../../models/Submission', () => ({ findById: () => ({ lean: async () => null }) }));

describe('student annotation attempt isolation (DV-6-03)', () => {
  const student = { _id: '507f1f77bcf86cd7994390aa', role: 'student', rootAccountId: 'acc1' };

  beforeEach(() => {
    jest.clearAllMocks();
    permissions.assertCanAnnotate.mockResolvedValue({});
    permissions.assertCanReadAnnotations.mockResolvedValue({});
  });

  it('DV-6-03: attempt 2 list omits attempt 1 marks', async () => {
    sessionService.loadSessionAsset.mockResolvedValue({
      session: {
        id: 'sess-a2',
        fileAssetId: '507f1f77bcf86cd7994390bb',
        submissionId: '507f1f77bcf86cd7994390cc',
        attempt: 2,
        enableAnnotations: true,
        rootAccountId: 'acc1',
      },
      asset: { _id: '507f1f77bcf86cd7994390bb' },
    });

    DocumentAnnotation.find.mockReturnValue({
      sort: () => ({
        lean: async () => [
          {
            uuid: 'a2-only',
            type: 'point',
            page: 1,
            color: 'Red',
            geometry: { x: 0.2, y: 0.2 },
            comments: [],
            attempt: 2,
          },
        ],
      }),
    });

    const list = await annotationService.listAnnotations(student, 'sess-a2');
    expect(DocumentAnnotation.find).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 2, deletedAt: null })
    );
    expect(list.map((a) => a.uuid)).toEqual(['a2-only']);
    expect(list.every((a) => a.attempt === 2)).toBe(true);
  });
});
