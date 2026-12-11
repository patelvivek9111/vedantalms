import React from 'react';
import { isDocViewerAnnotationsEnabled } from './flags';
import { isDocViewerPdfFile } from './pdfGate';
import type { NormalizedFile } from '../../utils/fileTypes';

type DocViewerAnnotateButtonProps = {
  file: NormalizedFile;
  label?: string;
  className?: string;
  onClick: (file: NormalizedFile) => void;
};

/**
 * Flag + PDF gated entry. Renders nothing when DocViewer is disabled or file is not PDF.
 */
const DocViewerAnnotateButton: React.FC<DocViewerAnnotateButtonProps> = ({
  file,
  label = 'Annotate',
  className = '',
  onClick,
}) => {
  if (!isDocViewerAnnotationsEnabled() || !isDocViewerPdfFile(file)) {
    return null;
  }

  return (
    <button
      type="button"
      data-testid="docviewer-annotate-button"
      data-file-asset-id={file.fileAssetId}
      className={
        className ||
        'inline-flex items-center rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-100 dark:hover:bg-indigo-900'
      }
      onClick={(e) => {
        e.stopPropagation();
        onClick(file);
      }}
    >
      {label}
    </button>
  );
};

export default DocViewerAnnotateButton;
