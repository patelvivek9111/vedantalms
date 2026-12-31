const annotationService = require('../../../services/docviewer/annotation.service');
const sessionService = require('../../../services/docviewer/session.service');
const permissions = require('../../../services/docviewer/permissions.service');
const DocumentAnnotation = require('../../../models/documentAnnotation.model');

jest.mock('../../../services/docviewer/session.service');
jest.mock('../../../services/docviewer/permissions.service');
jest.mock('../../../models/documentAnnotation.model');
jest.mock('../../../models/Submission', () => ({ findById: () => ({ lean: async () => null }) }));

describe('docviewer annotation phase 4 (DV-4-01 / DV-4-02)', () => {
  const teacher = { _id: '507f1f77bcf86cd799439011', role: 'teacher', rootAccountId: 'acc1' };

  const baseSession = {
    id: 'sess1',
    userId: String(teacher._id),
    fileAssetId: '507f1f77bcf86cd799439022',
    submissionId: '507f1f77bcf86cd799439033',
    attempt: 1,
    enableAnnotations: true,
    rootAccountId: 'acc1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    sessionService.loadSessionAsset.mockResolvedValue({
      session: baseSession,
      asset: { _id: baseSession.fileAssetId },
    });
    permissions.assertCanAnnotate.mockResolvedValue({});
    permissions.assertCanReadAnnotations.mockResolvedValue({});
    permissions.assertCanComment.mockResolvedValue({});
  });

  function mockLeanList(rows) {
    DocumentAnnotation.find.mockReturnValue({
      sort: () => ({ lean: async () => rows }),
    });
  }

  function makeDoc(partial) {
    return {
      text: '',
      comments: [],
      submission: baseSession.submissionId,
      attempt: 1,
      fileAsset: baseSession.fileAssetId,
      createdBy: teacher._id,
      toObject() {
        return this;
      },
      ...partial,
    };
  }

  it('DV-4-01 creates highlight/freetext/strikeout/draw and list returns types', async () => {
    const specs = [
      {
        type: 'highlight',
        uuid: 'hl-1',
        geometry: { quads: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.05 }] },
      },
      {
        type: 'freetext',
        uuid: 'ft-1',
        geometry: { x: 0.2, y: 0.3, size: 16 },
        text: 'Nice work',
      },
      {
        type: 'strikeout',
        uuid: 'so-1',
        geometry: { quads: [{ x: 0.1, y: 0.4, w: 0.4, h: 0.04 }] },
      },
      {
        type: 'draw',
        uuid: 'dr-1',
        geometry: {
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.2, y: 0.2 },
            { x: 0.3, y: 0.15 },
          ],
        },
      },
    ];

    const createdRows = [];
    for (const spec of specs) {
      const row = makeDoc({
        uuid: spec.uuid,
        type: spec.type,
        page: 1,
        color: 'Red',
        geometry: spec.geometry,
        text: spec.text || '',
      });
      DocumentAnnotation.create.mockResolvedValueOnce(row);
      const out = await annotationService.createAnnotation(teacher, 'sess1', {
        type: spec.type,
        page: 1,
        color: 'Red',
        geometry: spec.geometry,
        text: spec.text,
        uuid: spec.uuid,
      });
      expect(out.type).toBe(spec.type);
      expect(out.uuid).toBe(spec.uuid);
      createdRows.push(row);
    }

    mockLeanList(createdRows);
    const list = await annotationService.listAnnotations(teacher, 'sess1');
    expect(list.map((a) => a.type).sort()).toEqual(['draw', 'freetext', 'highlight', 'strikeout']);
  });

  it('DV-4-02 add comment → patch body → list shows edited text', async () => {
    const doc = {
      uuid: 'ann-c',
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

    await annotationService.addComment(teacher, 'sess1', 'ann-c', {
      body: 'Original note',
      uuid: 'cmt-1',
    });
    expect(doc.comments).toHaveLength(1);
    expect(doc.comments[0].body).toBe('Original note');

    await annotationService.updateComment(teacher, 'sess1', 'ann-c', 'cmt-1', {
      body: 'Edited note',
    });
    expect(doc.comments[0].body).toBe('Edited note');

    mockLeanList([
      {
        ...doc,
        comments: [{ uuid: 'cmt-1', author: teacher._id, body: 'Edited note', createdAt: new Date() }],
      },
    ]);
    const list = await annotationService.listAnnotations(teacher, 'sess1');
    expect(list[0].comments[0].body).toBe('Edited note');
  });
});
