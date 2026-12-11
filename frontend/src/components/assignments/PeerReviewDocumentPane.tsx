import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import api from '../../services/api';
import { useFileDownload } from '../../hooks/useFileDownload';
import { useAuthenticatedFileBlob } from '../../hooks/useAuthenticatedFileBlob';
import {
  detectPreviewKind,
  extractFileAssetId,
  isDocxFile,
  isMongoObjectId,
  preferFileDisplayName,
  type NormalizedFile,
} from '../../utils/fileTypes';
import PdfPreview from '../files/previews/PdfPreview';
import ImagePreview from '../files/previews/ImagePreview';
import { LoadingInline } from '../../design-system';

const DocxPreview = lazy(() => import('../files/previews/DocxPreview'));

type Props = {
  files: NormalizedFile[];
  activeFile: NormalizedFile | null;
  onSelectFile: (file: NormalizedFile) => void;
};

function resolveSecureAssetId(file: NormalizedFile): string | null {
  const candidates = [file.fileAssetId, extractFileAssetId(file.url || '')];
  for (const candidate of candidates) {
    if (candidate && isMongoObjectId(String(candidate))) return String(candidate);
  }
  return null;
}

const PeerReviewDocumentPane: React.FC<Props> = ({ files, activeFile, onSelectFile }) => {
  const { downloadFile } = useFileDownload();
  const [resolved, setResolved] = useState<NormalizedFile | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);

  const fileAssetId = activeFile ? resolveSecureAssetId(activeFile) : null;
  const display = resolved || activeFile;
  const kind = display
    ? detectPreviewKind({ name: display.name, mimeType: display.mimeType })
    : ('unsupported' as const);

  useEffect(() => {
    if (!activeFile || !fileAssetId) {
      setResolved(activeFile);
      return;
    }
    let cancelled = false;
    setMetaLoading(true);
    api
      .get(`/files/${fileAssetId}/metadata`)
      .then((res) => {
        if (cancelled) return;
        const m = res.data?.data || res.data;
        if (m?.originalName || m?.mimeType) {
          setResolved({
            ...activeFile,
            fileAssetId,
            name: preferFileDisplayName(activeFile.name, m.originalName),
            mimeType: m.mimeType || activeFile.mimeType,
            size: m.size ?? activeFile.size,
          });
        } else {
          setResolved({ ...activeFile, fileAssetId });
        }
      })
      .catch(() => {
        if (!cancelled) setResolved({ ...activeFile, fileAssetId });
      })
      .finally(() => {
        if (!cancelled) setMetaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFile, fileAssetId]);

  const needsBlob = Boolean(fileAssetId) && (kind === 'pdf' || kind === 'image');
  const { blobUrl, loading: blobLoading, error: blobError } = useAuthenticatedFileBlob(
    fileAssetId || undefined,
    needsBlob,
    {
      resourcePath: 'stream',
      fileName: display?.name,
      mimeType: display?.mimeType,
    }
  );

  const empty = !files.length;

  const fileButtons = useMemo(
    () =>
      files.map((file, index) => {
        const key = file.fileAssetId || file.url || String(index);
        const selected =
          activeFile &&
          ((file.fileAssetId && file.fileAssetId === activeFile.fileAssetId) ||
            file.url === activeFile.url);
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelectFile(file)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium ${
              selected
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {file.name || `File ${index + 1}`}
          </button>
        );
      }),
    [files, activeFile, onSelectFile]
  );

  return (
    <aside
      className="flex h-full min-h-[28rem] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900 lg:min-h-0"
      data-testid="peer-review-document-pane"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-slate-700">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-slate-500" />
          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {display?.name || 'Submission file'}
          </span>
        </div>
        {display ? (
          <button
            type="button"
            onClick={() => void downloadFile(display.url, display.name, display.fileAssetId)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
        ) : null}
      </div>

      {files.length > 1 ? (
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
          {fileButtons}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {empty ? (
          <p className="text-sm text-slate-500">No file attached to this submission.</p>
        ) : metaLoading || blobLoading ? (
          <LoadingInline label="Loading document…" />
        ) : blobError ? (
          <p className="text-sm text-red-600">{blobError}</p>
        ) : kind === 'pdf' && blobUrl ? (
          <PdfPreview url={blobUrl} title={display?.name || 'PDF'} />
        ) : kind === 'image' && blobUrl ? (
          <ImagePreview url={blobUrl} alt={display?.name || 'Image'} />
        ) : kind === 'office' && isDocxFile(display || { name: '' }) && fileAssetId ? (
          <Suspense fallback={<LoadingInline label="Loading Word preview…" />}>
            <DocxPreview fileAssetId={fileAssetId} fileName={display?.name || 'document.docx'} />
          </Suspense>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center dark:border-slate-600">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              This file type can’t be previewed inline.
            </p>
            {display ? (
              <button
                type="button"
                className="mt-3 text-sm font-medium text-indigo-600 underline"
                onClick={() => void downloadFile(display.url, display.name, display.fileAssetId)}
              >
                Download to view
              </button>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
};

export default PeerReviewDocumentPane;
