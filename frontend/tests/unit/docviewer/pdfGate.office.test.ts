import { describe, expect, it, afterEach, vi } from 'vitest';
import { detectPreviewKind, isDocxFile } from '../../../src/utils/fileTypes';

describe('DocViewer pdfGate Office + Eye regression (DV-5-04)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('DV-5-04: Eye DOCX still classified as office / DocxPreview path (not pdf)', () => {
    const docx = {
      name: 'essay.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
    expect(detectPreviewKind(docx)).toBe('office');
    expect(isDocxFile(docx)).toBe(true);
    expect(detectPreviewKind(docx)).not.toBe('pdf');
  });

  it('DV-5-04: Annotate gate allows Office when flag on without changing Eye kind', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'true');
    const { isDocViewerAnnotatableFile, listDocViewerPdfFiles } = await import(
      '../../../src/features/docviewer/pdfGate'
    );

    const docxFile = {
      fileAssetId: '507f1f77bcf86cd799439022',
      name: 'essay.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
    const pngFile = {
      fileAssetId: '507f1f77bcf86cd799439033',
      name: 'pic.png',
      mimeType: 'image/png',
    };

    expect(isDocViewerAnnotatableFile(docxFile)).toBe(true);
    expect(listDocViewerPdfFiles([docxFile as never, pngFile as never])).toHaveLength(1);
    // Eye classification unchanged
    expect(detectPreviewKind(docxFile)).toBe('office');
  });
});
