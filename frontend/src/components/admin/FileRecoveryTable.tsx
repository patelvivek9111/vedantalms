import React, { useCallback, useEffect, useState } from 'react';
import { fetchRecoverableFiles, type RecoverableFile } from '../../services/recoveryApi';
import { ErrorBanner, LoadingInline } from '../../design-system';
import { words } from '../../utils/plainText';

const PAGE_SIZE = 50;
const ROW_H = 44;
const VIEW_H = 360;

interface FileRecoveryTableProps {
  filter: string;
  search?: string;
  selectedId: string | null;
  onSelect: (file: RecoverableFile) => void;
  refreshKey?: number;
}

function statusLabel(file: RecoverableFile, filter: string) {
  if (file.isDeleted) return 'deleted';
  if (file.scanStatus === 'unsafe') return 'unsafe';
  if (filter === 'quarantine') return 'quarantine';
  return words(file.category || 'file');
}

const FileRecoveryTable: React.FC<FileRecoveryTableProps> = ({
  filter,
  search,
  selectedId,
  onSelect,
  refreshKey = 0,
}) => {
  const [items, setItems] = useState<RecoverableFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const loadPage = useCallback(
    async (cursor?: string, append = false) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError('');
      try {
        const res = await fetchRecoverableFiles({
          filter,
          search: search || undefined,
          cursor,
          limit: PAGE_SIZE,
        });
        if (!res.success) {
          setError('Failed to load recoverable files');
          return;
        }
        setItems((prev) => (append ? [...prev, ...res.data.items] : res.data.items));
        setNextCursor(res.data.nextCursor);
        setHasMore(Boolean(res.data.hasMore && res.data.nextCursor));
      } catch {
        setError('Failed to load recoverable files');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [filter, search]
  );

  useEffect(() => {
    void loadPage(undefined, false);
  }, [loadPage, refreshKey]);

  if (loading) return <LoadingInline label="Loading files…" />;
  if (error) return <ErrorBanner message={error} onRetry={() => void loadPage(undefined, false)} />;

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-ms-line" style={{ height: VIEW_H }}>
      <div className="flex-1 overflow-y-auto" role="listbox" aria-label="Recoverable files">
        {items.map((file) => (
          <button
            key={file._id}
            type="button"
            role="option"
            aria-selected={selectedId === file._id}
            onClick={() => onSelect(file)}
            className={`flex w-full items-center gap-3 border-b border-ms-line px-4 text-left ${
              selectedId === file._id ? 'bg-ms-sunk' : 'hover:bg-ms-sunk'
            }`}
            style={{ minHeight: ROW_H }}
          >
            <span className="min-w-0 flex-1 truncate text-[16px] font-medium text-ms-ink">
              {file.originalName}
            </span>
            <span className="shrink-0 text-[15px] capitalize text-ms-muted">{statusLabel(file, filter)}</span>
          </button>
        ))}
        {!items.length && <p className="p-4 text-[16px] text-ms-muted">No files match this filter.</p>}
      </div>
      {hasMore && nextCursor && (
        <div className="border-t border-ms-line bg-ms-sunk p-2">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadPage(nextCursor, true)}
            className="w-full rounded-md border border-ms-line px-3 py-2 text-[15px] text-ms-ink hover:bg-ms-page disabled:opacity-50"
          >
            {loadingMore ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </div>
  );
};

export default FileRecoveryTable;
