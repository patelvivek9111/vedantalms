const annotationService = require('../../../services/docviewer/annotation.service');
const sessionService = require('../../../services/docviewer/session.service');
const permissions = require('../../../services/docviewer/permissions.service');
const DocumentAnnotation = require('../../../models/documentAnnotation.model');

jest.mock('../../../services/docviewer/session.service');
jest.mock('../../../services/docviewer/permissions.service');
jest.mock('../../../models/documentAnnotation.model');
jest.mock('../../../models/Submission', () => ({ findById: () => ({ lean: async () => null }) }));

describe('docviewer student reply (DV-4-04 / DV-4-05)', () => {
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

  it('DV-4-04: student addComment succeeds under read ACL', async () => {
    permissions.assertCanComment.mockResolvedValue({});
    const doc = {
      uuid: 'mark-1',
      type: 'point',
      page: 1,
      color: 'Red',
      geometry: { x: 0.2, y: 0.3 },
      text: '',
      comments: [],
      updatedBy: null,
      save: jest.fn(async function save() {
        return this;
      }),
      toObject() {
        return this;
      },
    };
    DocumentAnnotation.findOne.mockResolvedValue(doc);

    const out = await annotationService.addComment(student, 'sess-stu', 'mark-1', {
      body: 'Thanks for the feedback',
      uuid: 'reply-1',
    });

    expect(permissions.assertCanComment).toHaveBeenCalled();
    expect(permissions.assertCanAnnotate).not.toHaveBeenCalled();
    expect(out.comments).toHaveLength(1);
    expect(out.comments[0].body).toBe('Thanks for the feedback');
    expect(doc.geometry).toEqual({ x: 0.2, y: 0.3 });
  });

  it('DV-4-05: student create/update geometry still 403 after comment', async () => {
    permissions.assertCanComment.mockResolvedValue({});
    const denied = Object.assign(new Error('Not allowed to annotate this document'), {
      statusCode: 403,
    });
    permissions.assertCanAnnotate.mockRejectedValue(denied);

    const doc = {
      uuid: 'mark-1',
      type: 'point',
      page: 1,
      color: 'Red',
      geometry: { x: 0.2, y: 0.3 },
      text: '',
      comments: [],
      updatedBy: null,
      save: jest.fn(async function save() {
        return this;
      }),
      toObject() {
        return this;
      },
    };
    DocumentAnnotation.findOne.mockResolvedValue(doc);

    await annotationService.addComment(student, 'sess-stu', 'mark-1', {
      body: 'Reply ok',
      uuid: 'reply-2',
    });

    await expect(
      annotationService.createAnnotation(student, 'sess-stu', {
        type: 'highlight',
        page: 1,
        geometry: { quads: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.05 }] },
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      annotationService.updateAnnotation(student, 'sess-stu', 'mark-1', {
        geometry: { x: 0.9, y: 0.9 },
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    expect(doc.geometry).toEqual({ x: 0.2, y: 0.3 });
  });
});
