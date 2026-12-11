import React from 'react';
import { clampPage, zoomIn, zoomOut } from './viewerBounds';

type DocViewerNavBarProps = {
  page: number;
  pageCount: number;
  zoom: number;
  rotation: number;
  fitMode: boolean;
  fileName?: string;
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: number) => void;
  onRotate: () => void;
  onToggleFit: () => void;
  onDownload?: () => void;
  downloadBusy?: boolean;
  onAttachFeedback?: () => void;
  attachFeedbackBusy?: boolean;
  attachFeedbackDone?: boolean;
};

const DocViewerNavBar: React.FC<DocViewerNavBarProps> = ({
  page,
  pageCount,
  zoom,
  rotation,
  fitMode,
  fileName,
  onPageChange,
  onZoomChange,
  onRotate,
  onToggleFit,
  onDownload,
  downloadBusy = false,
  onAttachFeedback,
  attachFeedbackBusy = false,
  attachFeedbackDone = false,
}) => {
  const safePage = clampPage(page, pageCount);

  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
      data-testid="docviewer-nav"
      role="toolbar"
      aria-label="Document navigation"
    >
      <span className="truncate max-w-[12rem] font-medium" title={fileName}>
        {fileName || 'Document'}
      </span>

      {onDownload && (
        <button
          type="button"
          className="rounded px-2 py-1 hover:bg-gray-200 disabled:opacity-40 dark:hover:bg-gray-800"
          aria-label="Download annotated PDF"
          disabled={downloadBusy}
          onClick={onDownload}
        >
          Download annotated PDF
        </button>
      )}

      {onAttachFeedback && (
        <button
          type="button"
          className="rounded px-2 py-1 text-indigo-700 hover:bg-indigo-50 disabled:opacity-40 dark:text-indigo-300 dark:hover:bg-indigo-950"
          aria-label="Add to student feedback"
          data-testid="docviewer-attach-feedback"
          disabled={attachFeedbackBusy}
          onClick={onAttachFeedback}
        >
          {attachFeedbackBusy
            ? 'Adding…'
            : attachFeedbackDone
              ? 'Added to feedback'
              : 'Add to student feedback'}
        </button>
      )}

      <div className="mx-2 h-5 w-px bg-gray-300 dark:bg-gray-600" aria-hidden />

      <button
        type="button"
        className="rounded px-2 py-1 hover:bg-gray-200 disabled:opacity-40 dark:hover:bg-gray-800"
        aria-label="Previous page"
        disabled={safePage <= 1}
        onClick={() => onPageChange(safePage - 1)}
      >
        ‹
      </button>
      <span aria-live="polite">
        Page {safePage} of {Math.max(1, pageCount)}
      </span>
      <button
        type="button"
        className="rounded px-2 py-1 hover:bg-gray-200 disabled:opacity-40 dark:hover:bg-gray-800"
        aria-label="Next page"
        disabled={safePage >= pageCount}
        onClick={() => onPageChange(safePage + 1)}
      >
        ›
      </button>

      <div className="mx-2 h-5 w-px bg-gray-300 dark:bg-gray-600" aria-hidden />

      <button
        type="button"
        className="rounded px-2 py-1 hover:bg-gray-200 dark:hover:bg-gray-800"
        aria-label="Zoom Out"
        onClick={() => onZoomChange(zoomOut(zoom))}
      >
        −
      </button>
      <span aria-label="ZOOM">{Math.round(zoom * 100)}%</span>
      <button
        type="button"
        className="rounded px-2 py-1 hover:bg-gray-200 dark:hover:bg-gray-800"
        aria-label="Zoom In"
        onClick={() => onZoomChange(zoomIn(zoom))}
      >
        +
      </button>

      <button
        type="button"
        className="rounded px-2 py-1 hover:bg-gray-200 dark:hover:bg-gray-800"
        aria-label="Rotate Page Clockwise By 90 Degrees"
        title={`Rotated ${rotation}°`}
        onClick={onRotate}
      >
        ⟳
      </button>

      <button
        type="button"
        className={`rounded px-2 py-1 hover:bg-gray-200 dark:hover:bg-gray-800 ${fitMode ? 'bg-gray-200 dark:bg-gray-700' : ''}`}
        aria-label="Fit to view"
        aria-pressed={fitMode}
        onClick={onToggleFit}
      >
        Fit
      </button>
    </div>
  );
};

export default DocViewerNavBar;
