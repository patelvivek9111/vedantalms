import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

describe('DocViewerAnnotateButton (DV-3-01 / DV-3-02 / DV-3-06)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const pdfFile = {
    fileAssetId: '507f1f77bcf86cd799439011',
    name: 'essay.pdf',
    url: '/api/files/507f1f77bcf86cd799439011/download',
    mimeType: 'application/pdf',
  };

  const docxFile = {
    fileAssetId: '507f1f77bcf86cd799439022',
    name: 'essay.docx',
    url: '/api/files/507f1f77bcf86cd799439022/download',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };

  it('DV-3-01: hidden when flag is off', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'false');
    const { default: DocViewerAnnotateButton } = await import(
      '../../../src/features/docviewer/DocViewerAnnotateButton'
    );
    const { container } = render(
      <DocViewerAnnotateButton file={pdfFile} onClick={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('docviewer-annotate-button')).not.toBeInTheDocument();
  });

  it('DV-3-02: visible for PDF when flag is on', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'true');
    const { default: DocViewerAnnotateButton } = await import(
      '../../../src/features/docviewer/DocViewerAnnotateButton'
    );
    const onClick = vi.fn();
    render(<DocViewerAnnotateButton file={pdfFile} onClick={onClick} />);
    const btn = screen.getByTestId('docviewer-annotate-button');
    expect(btn).toBeInTheDocument();
    await userEvent.click(btn);
    expect(onClick).toHaveBeenCalledWith(pdfFile);
  });

  it('DV-3-06: unsupported types never show Annotate; Office is eligible since Phase 5', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'true');
    const { default: DocViewerAnnotateButton } = await import(
      '../../../src/features/docviewer/DocViewerAnnotateButton'
    );
    render(<DocViewerAnnotateButton file={docxFile} onClick={vi.fn()} />);
    expect(screen.getByTestId('docviewer-annotate-button')).toBeInTheDocument();

    const { container } = render(
      <DocViewerAnnotateButton
        file={{
          fileAssetId: '507f1f77bcf86cd799439099',
          name: 'pic.png',
          url: '/api/files/x/download',
          mimeType: 'image/png',
        }}
        onClick={vi.fn()}
      />
    );
    expect(container.querySelector('[data-testid="docviewer-annotate-button"]')).toBeNull();
  });
});

