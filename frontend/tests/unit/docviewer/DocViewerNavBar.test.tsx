import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DocViewerNavBar from '../../../src/features/docviewer/DocViewerNavBar';

describe('DocViewerNavBar (DV-1-02 / DV-5-01)', () => {
  it('renders page / zoom / rotate / fit controls', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const onZoomChange = vi.fn();
    const onRotate = vi.fn();
    const onToggleFit = vi.fn();

    render(
      <DocViewerNavBar
        page={2}
        pageCount={5}
        zoom={1}
        rotation={0}
        fitMode={false}
        fileName="essay.pdf"
        onPageChange={onPageChange}
        onZoomChange={onZoomChange}
        onRotate={onRotate}
        onToggleFit={onToggleFit}
      />
    );

    expect(screen.getByTestId('docviewer-nav')).toBeInTheDocument();
    expect(screen.getByText(/Page 2 of 5/)).toBeInTheDocument();
    expect(screen.getByLabelText('ZOOM')).toHaveTextContent('100%');

    await user.click(screen.getByLabelText('Next page'));
    expect(onPageChange).toHaveBeenCalledWith(3);

    await user.click(screen.getByLabelText('Zoom In'));
    expect(onZoomChange).toHaveBeenCalled();

    await user.click(screen.getByLabelText('Rotate Page Clockwise By 90 Degrees'));
    expect(onRotate).toHaveBeenCalled();

    await user.click(screen.getByLabelText('Fit to view'));
    expect(onToggleFit).toHaveBeenCalled();
  });

  it('DV-5-01 exposes Download annotated PDF control', async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    render(
      <DocViewerNavBar
        page={1}
        pageCount={1}
        zoom={1}
        rotation={0}
        fitMode
        fileName="essay.pdf"
        onPageChange={vi.fn()}
        onZoomChange={vi.fn()}
        onRotate={vi.fn()}
        onToggleFit={vi.fn()}
        onDownload={onDownload}
      />
    );
    const btn = screen.getByLabelText('Download annotated PDF');
    expect(btn).toBeInTheDocument();
    await user.click(btn);
    expect(onDownload).toHaveBeenCalled();
  });

  it('exposes Add to student feedback next to download', async () => {
    const user = userEvent.setup();
    const onAttachFeedback = vi.fn();
    render(
      <DocViewerNavBar
        page={1}
        pageCount={1}
        zoom={1}
        rotation={0}
        fitMode
        fileName="essay.pdf"
        onPageChange={vi.fn()}
        onZoomChange={vi.fn()}
        onRotate={vi.fn()}
        onToggleFit={vi.fn()}
        onDownload={vi.fn()}
        onAttachFeedback={onAttachFeedback}
      />
    );
    const btn = screen.getByTestId('docviewer-attach-feedback');
    expect(btn).toHaveTextContent('Add to student feedback');
    await user.click(btn);
    expect(onAttachFeedback).toHaveBeenCalled();
  });
});

