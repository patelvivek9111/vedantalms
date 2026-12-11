import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import DocViewerApp from './DocViewerApp';
import type { AttachedFeedbackFile } from './api/docviewerApi';

export type DocViewerPanelTarget = {
  fileAssetId: string;
  submissionId?: string;
  attempt?: number;
  title?: string;
};

type DocViewerPanelProps = {
  open: boolean;
  target: DocViewerPanelTarget | null;
  onClose: () => void;
  onFeedbackAttached?: (payload: {
    fileAsset: AttachedFeedbackFile;
    submissionId: string;
    teacherFeedbackFileAssetIds: string[];
  }) => void;
};

/**
 * Full-screen-ish modal hosting DocViewerApp.
 * Remount via key on target so student prev/next never leaks marks.
 */
const DocViewerPanel: React.FC<DocViewerPanelProps> = ({
  open,
  target,
  onClose,
  onFeedbackAttached,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open || !target?.fileAssetId) return null;

  const attempt = target.attempt && target.attempt > 0 ? target.attempt : 1;
  const panelKey = `${target.submissionId || 'none'}:${target.fileAssetId}:${attempt}`;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-2 sm:p-4"
      data-testid="docviewer-panel"
      role="dialog"
      aria-modal="true"
      aria-label={target.title || 'DocViewer'}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label="Close DocViewer overlay"
        onClick={onClose}
      />
      <div className="relative z-10 flex h-[min(92vh,920px)] w-full max-w-6xl flex-col overflow-hidden rounded-lg bg-white shadow-xl dark:bg-gray-950">
        <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-3 py-2 dark:border-gray-700">
          <h2 className="truncate text-sm font-semibold text-gray-900 dark:text-gray-50">
            {target.title || 'Document annotations'}
          </h2>
          <button
            type="button"
            className="rounded p-1.5 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
            aria-label="Close DocViewer"
            data-testid="docviewer-panel-close"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden p-2">
          <DocViewerApp
            key={panelKey}
            fileAssetId={target.fileAssetId}
            submissionId={target.submissionId}
            attempt={attempt}
            onFeedbackAttached={onFeedbackAttached}
          />
        </div>
      </div>
    </div>
  );
};

export default DocViewerPanel;
