import React, { useState } from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { NormalizedFile } from '../../../src/utils/fileTypes';

describe('grading annotate row smoke (DV-3-02 / DV-3-07)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const pdf: NormalizedFile = {
    fileAssetId: '507f1f77bcf86cd799439011',
    name: 'hw.pdf',
    url: '/api/files/507f1f77bcf86cd799439011/download',
    mimeType: 'application/pdf',
  };

  it('DV-3-07: grade/rubric/feedback selectors remain with Annotate present', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'true');
    const { default: DocViewerAnnotateButton } = await import(
      '../../../src/features/docviewer/DocViewerAnnotateButton'
    );

    function Smoke() {
      return (
        <div>
          <div data-testid="overall-grade">Overall grade</div>
          <div data-testid="rubric-panel">Rubric</div>
          <div data-testid="feedback-files">Feedback files</div>
          <div data-testid="grading-uploaded-files">
            <button type="button" data-testid="eye-preview">
              Eye preview
            </button>
            <div data-testid="docviewer-annotate-row">
              <DocViewerAnnotateButton file={pdf} onClick={vi.fn()} />
            </div>
          </div>
        </div>
      );
    }

    render(<Smoke />);
    expect(screen.getByTestId('overall-grade')).toBeInTheDocument();
    expect(screen.getByTestId('rubric-panel')).toBeInTheDocument();
    expect(screen.getByTestId('feedback-files')).toBeInTheDocument();
    expect(screen.getByTestId('eye-preview')).toBeInTheDocument();
    expect(screen.getByTestId('docviewer-annotate-button')).toBeInTheDocument();
  });

  it('opens panel from Annotate without removing Eye', async () => {
    vi.stubEnv('VITE_DOCVIEWER_ANNOTATIONS', 'true');
    const { default: DocViewerAnnotateButton } = await import(
      '../../../src/features/docviewer/DocViewerAnnotateButton'
    );
    const user = userEvent.setup();

    function Smoke() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" data-testid="eye-preview">
            Eye preview
          </button>
          <DocViewerAnnotateButton file={pdf} onClick={() => setOpen(true)} />
          {open ? <div data-testid="docviewer-panel">panel</div> : null}
        </div>
      );
    }

    render(<Smoke />);
    await user.click(screen.getByTestId('docviewer-annotate-button'));
    expect(screen.getByTestId('docviewer-panel')).toBeInTheDocument();
    expect(screen.getByTestId('eye-preview')).toBeInTheDocument();
  });
});
