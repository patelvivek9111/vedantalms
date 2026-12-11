const { PDFDocument, rgb } = require('pdf-lib');
const exportService = require('../../../services/docviewer/export.service');
const sessionService = require('../../../services/docviewer/session.service');
const annotationService = require('../../../services/docviewer/annotation.service');
const permissions = require('../../../services/docviewer/permissions.service');
const convertService = require('../../../services/docviewer/convert.service');

jest.mock('../../../services/docviewer/session.service');
jest.mock('../../../services/docviewer/annotation.service');
jest.mock('../../../services/docviewer/permissions.service');
jest.mock('../../../services/docviewer/convert.service', () => ({
  ensurePdfBuffer: jest.fn(),
}));

async function minimalPdfBuffer() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 600]);
  page.drawText('hello', { x: 50, y: 500, size: 12, color: rgb(0, 0, 0) });
  return Buffer.from(await doc.save());
}

describe('docviewer export.service (DV-5-01)', () => {
  const teacher = { _id: '507f1f77bcf86cd799439011', role: 'teacher', rootAccountId: 'acc1' };
  const session = {
    id: 'sess1',
    fileAssetId: '507f1f77bcf86cd799439022',
    submissionId: '507f1f77bcf86cd799439033',
    attempt: 1,
    originalName: 'essay.pdf',
    rootAccountId: 'acc1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    sessionService.loadSessionAsset.mockResolvedValue({
      session,
      asset: { _id: session.fileAssetId, mimeType: 'application/pdf', originalName: 'essay.pdf' },
    });
    permissions.assertCanReadAnnotations.mockResolvedValue({});
  });

  it('DV-5-01 builds annotated PDF with mark stamps', async () => {
    const source = await minimalPdfBuffer();
    convertService.ensurePdfBuffer.mockResolvedValue(source);
    annotationService.listAnnotations.mockResolvedValue([
      {
        uuid: 'p1',
        type: 'point',
        page: 1,
        color: 'Red',
        geometry: { x: 0.2, y: 0.3 },
        text: '',
      },
      {
        uuid: 'a1',
        type: 'area',
        page: 1,
        color: 'Blue',
        geometry: { x: 0.1, y: 0.1, w: 0.2, h: 0.15 },
        text: '',
      },
      {
        uuid: 'h1',
        type: 'highlight',
        page: 1,
        color: 'Yellow',
        geometry: { quads: [{ x: 0.1, y: 0.5, w: 0.4, h: 0.04 }] },
        text: '',
      },
    ]);

    const result = await exportService.buildAnnotatedPdf(teacher, 'sess1');
    expect(result.contentType).toBe('application/pdf');
    expect(result.filename).toBe('essay-annotated.pdf');
    expect(Buffer.isBuffer(result.buffer)).toBe(true);
    expect(result.buffer.slice(0, 4).toString()).toBe('%PDF');
    expect(result.buffer.length).toBeGreaterThan(source.length);

    const loaded = await PDFDocument.load(result.buffer);
    expect(loaded.getPageCount()).toBe(1);
  });
});
