const annotationService = require('../../../services/docviewer/annotation.service');
const sessionService = require('../../../services/docviewer/session.service');
const permissions = require('../../../services/docviewer/permissions.service');
const DocumentAnnotation = require('../../../models/documentAnnotation.model');

jest.mock('../../../services/docviewer/session.service');
jest.mock('../../../services/docviewer/permissions.service');
jest.mock('../../../models/documentAnnotation.model');
jest.mock('../../../models/Submission', () => ({ findById: () => ({ lean: async () => null }) }));

describe('docviewer annotation.service (DV-2-02..07)', () => {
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
  });

  function mockLeanList(rows) {
    DocumentAnnotation.find.mockReturnValue({
      sort: () => ({ lean: async () => rows }),
    });
  }

  it('DV-2-02 creates point and lists it', async () => {
    const created = {
      uuid: 'ann-1',
      type: 'point',
      page: 1,
      color: 'Red',
      geometry: { x: 0.2, y: 0.3 },
      text: '',
      comments: [],
      submission: baseSession.submissionId,
      attempt: 1,
      fileAsset: baseSession.fileAssetId,
      createdBy: teacher._id,
      toObject() {
        return this;
      },
    };
    DocumentAnnotation.create.mockResolvedValue(created);
    mockLeanList([created]);

    const out = await annotationService.createAnnotation(teacher, 'sess1', {
      type: 'point',
      page: 1,
      color: 'Red',
      geometry: { x: 0.2, y: 0.3 },
      uuid: 'ann-1',
    });
    expect(out.uuid).toBe('ann-1');

    const list = await annotationService.listAnnotations(teacher, 'sess1');
    expect(list).toHaveLength(1);
    expect(list[0].uuid).toBe('ann-1');
  });

  it('DV-2-03 soft-deletes so list omits the mark', async () => {
    const doc = {
      uuid: 'ann-del',
      type: 'point',
      page: 1,
      color: 'Red',
      geometry: { x: 0.1, y: 0.1 },
      comments: [],
      deletedAt: null,
      save: jest.fn(async function save() {
        return this;
      }),
    };
    DocumentAnnotation.findOne.mockResolvedValue(doc);
    mockLeanList([]);

    await annotationService.softDeleteAnnotation(teacher, 'sess1', 'ann-del');
    expect(doc.deletedAt).toBeInstanceOf(Date);
    expect(doc.save).toHaveBeenCalled();

    const list = await annotationService.listAnnotations(teacher, 'sess1');
    expect(list.find((a) => a.uuid === 'ann-del')).toBeUndefined();
  });

  it('DV-2-04 scopes list by attempt', async () => {
    sessionService.loadSessionAsset.mockResolvedValue({
      session: { ...baseSession, attempt: 1 },
      asset: { _id: baseSession.fileAssetId },
    });
    mockLeanList([]);
    await annotationService.listAnnotations(teacher, 'sess1');
    expect(DocumentAnnotation.find).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 1, deletedAt: null })
    );

    sessionService.loadSessionAsset.mockResolvedValue({
      session: { ...baseSession, attempt: 2 },
      asset: { _id: baseSession.fileAssetId },
    });
    mockLeanList([{ uuid: 'a2', type: 'point', page: 1, color: 'Red', geometry: {}, comments: [], attempt: 2 }]);
    const list2 = await annotationService.listAnnotations(teacher, 'sess2');
    expect(DocumentAnnotation.find).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 2 })
    );
    expect(list2.every((a) => a.attempt === 2)).toBe(true);
  });

  it('DV-2-05 student cannot create', async () => {
    permissions.assertCanAnnotate.mockRejectedValue(
      Object.assign(new Error('Not allowed to annotate this document'), { statusCode: 403 })
    );
    await expect(
      annotationService.createAnnotation(
        { _id: 'stu', role: 'student' },
        'sess1',
        { type: 'point', page: 1, geometry: { x: 0.1, y: 0.1 } }
      )
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('DV-2-06 peer cannot list', async () => {
    permissions.assertCanReadAnnotations.mockRejectedValue(
      Object.assign(new Error('Cannot view annotations for another student'), { statusCode: 403 })
    );
    await expect(
      annotationService.listAnnotations({ _id: 'peer', role: 'student' }, 'sess1')
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('DV-2-07 reload lists same uuid', async () => {
    const row = {
      uuid: 'persist-1',
      type: 'area',
      page: 1,
      color: 'Blue',
      geometry: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
      comments: [],
      attempt: 1,
      toObject() {
        return this;
      },
    };
    DocumentAnnotation.create.mockResolvedValue(row);
    await annotationService.createAnnotation(teacher, 'sess1', {
      type: 'area',
      page: 1,
      color: 'Blue',
      geometry: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
      uuid: 'persist-1',
    });
    mockLeanList([row]);
    const list = await annotationService.listAnnotations(teacher, 'sess-reload');
    expect(list.map((a) => a.uuid)).toContain('persist-1');
  });
});
