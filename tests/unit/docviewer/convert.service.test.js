const fs = require('fs');
const path = require('path');
const os = require('os');
const { PDFDocument } = require('pdf-lib');
const convertService = require('../../../services/docviewer/convert.service');
const fileStorage = require('../../../services/fileStorage.service');

jest.mock('../../../services/fileStorage.service', () => ({
  readStoredContent: jest.fn(),
}));

describe('docviewer convert.service (DV-5-02)', () => {
  it('classifies PDF and Office assets', () => {
    expect(
      convertService.isPdfAsset({ mimeType: 'application/pdf', originalName: 'a.pdf' })
    ).toBe(true);
    expect(
      convertService.isOfficeAsset({
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalName: 'notes.docx',
      })
    ).toBe(true);
    expect(
      convertService.isConvertibleAsset({
        mimeType: 'image/png',
        originalName: 'pic.png',
      })
    ).toBe(false);
  });

  it('DV-5-02 ensurePdfBuffer returns native PDF bytes', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const buf = Buffer.from(await doc.save());
    fileStorage.readStoredContent.mockResolvedValue(buf);

    const out = await convertService.ensurePdfBuffer({
      _id: 'pdf1',
      mimeType: 'application/pdf',
      originalName: 'essay.pdf',
    });
    expect(out.slice(0, 4).toString()).toBe('%PDF');
  });

  it('DV-5-02 Office asset uses convertOfficeToPdf and returns PDF buffer', async () => {
    const officeBytes = Buffer.from('PK fake-docx');
    fileStorage.readStoredContent.mockResolvedValue(officeBytes);

    const doc = await PDFDocument.create();
    doc.addPage([300, 400]);
    const pdfBuf = Buffer.from(await doc.save());

    const spy = jest
      .spyOn(convertService, 'convertOfficeToPdf')
      .mockImplementation(async (_input, outDir) => {
        fs.mkdirSync(outDir, { recursive: true });
        const out = path.join(outDir, 'source.pdf');
        fs.writeFileSync(out, pdfBuf);
        return out;
      });

    const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), 'dv-uploads-'));
    const prev = process.env.UPLOADS_DIR;
    process.env.UPLOADS_DIR = tmpUploads;

    try {
      const out = await convertService.ensurePdfBuffer({
        _id: '507f1f77bcf86cd799439099',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        originalName: 'essay.docx',
        checksumSha256: 'abc123',
      });
      expect(spy).toHaveBeenCalled();
      expect(out.slice(0, 4).toString()).toBe('%PDF');
    } finally {
      spy.mockRestore();
      if (prev == null) delete process.env.UPLOADS_DIR;
      else process.env.UPLOADS_DIR = prev;
      fs.rmSync(tmpUploads, { recursive: true, force: true });
    }
  });
});
