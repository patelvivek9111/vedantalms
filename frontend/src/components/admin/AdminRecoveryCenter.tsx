import React, { useState } from 'react';
import FileRecoveryTable from './FileRecoveryTable';
import FileAuditTimeline from './FileAuditTimeline';
import FileVersionRestoreDialog from './FileVersionRestoreDialog';
import { useDebounce } from '../../hooks/useDebounce';
import {
  restoreFile,
  previewRestore,
  quarantineFile,
  releaseQuarantine,
  postBulkRecovery,
  type RecoverableFile,
} from '../../services/recoveryApi';
import PlainFields from '../common/PlainFields';

const AdminRecoveryCenter: React.FC = () => {
  const [filter, setFilter] = useState('deleted');
  const [selected, setSelected] = useState<RecoverableFile | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [versionOpen, setVersionOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [restorePreview, setRestorePreview] = useState<Record<string, unknown> | null>(null);

  const bump = () => setRefreshKey((k) => k + 1);

  const runAction = async (fn: () => Promise<unknown>) => {
    setMessage('');
    try {
      await fn();
      setMessage('Action completed.');
      bump();
    } catch {
      setMessage('Action failed.');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-[21px] font-semibold text-ms-ink">File Recovery Center</h3>
        <p className="mt-1 text-[16px] text-ms-muted">
          Restore deleted files, manage quarantine, and review audit trails. All actions are logged.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <input
          type="search"
          placeholder="Search by filename…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-h-[44px] min-w-[200px] rounded-md border border-ms-line bg-ms-page px-3 py-2 text-[16px] text-ms-ink"
          aria-label="Search recoverable files"
        />
        {(['deleted', 'quarantine', 'all'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`min-h-[40px] rounded-md border px-3 py-2 text-[15px] capitalize ${
              filter === f
                ? 'border-ms-accent bg-ms-accent text-ms-on-accent'
                : 'border-ms-line text-ms-ink hover:bg-ms-sunk'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <FileRecoveryTable
            filter={filter}
            search={debouncedSearch}
            selectedId={selected?._id || null}
            onSelect={(f) => {
              setSelected(f);
              setSelectedIds(new Set([f._id]));
              setRestorePreview(null);
            }}
            refreshKey={refreshKey}
          />
        </div>
        <div className="space-y-3">
          {selected ? (
            <>
              <p className="truncate text-[16px] font-medium text-ms-ink">{selected.originalName}</p>
              <div className="flex flex-wrap gap-2">
                {filter === 'deleted' && (
                  <>
                    <button
                      type="button"
                      className="min-h-[40px] rounded-md border border-ms-line px-3 py-2 text-[15px] hover:bg-ms-sunk"
                      onClick={async () => {
                        try {
                          const res = await previewRestore(selected._id);
                          if (res.success) setRestorePreview(res.data as Record<string, unknown>);
                        } catch {
                          setMessage('Restore preview failed.');
                        }
                      }}
                    >
                      Preview restore
                    </button>
                    <button
                      type="button"
                      className="min-h-[40px] rounded-md bg-ms-accent px-3 py-2 text-[15px] font-medium text-ms-on-accent"
                      onClick={() => void runAction(() => restoreFile(selected._id))}
                    >
                      Restore file
                    </button>
                  </>
                )}
                {restorePreview && (
                  <div className="max-h-48 w-full overflow-auto rounded-md bg-ms-sunk p-3 text-[15px] text-ms-ink">
                    <PlainFields data={restorePreview} />
                  </div>
                )}
                <button
                  type="button"
                  className="min-h-[40px] rounded-md border border-ms-line px-3 py-2 text-[15px] hover:bg-ms-sunk"
                  onClick={() => setVersionOpen(true)}
                >
                  Version history
                </button>
                {selected.scanStatus !== 'unsafe' ? (
                  <button
                    type="button"
                    className="min-h-[40px] rounded-md bg-amber-700 px-3 py-2 text-[15px] font-medium text-white"
                    onClick={() => void runAction(() => quarantineFile(selected._id, 'admin'))}
                  >
                    Quarantine
                  </button>
                ) : (
                  <button
                    type="button"
                    className="min-h-[40px] rounded-md bg-ms-accent px-3 py-2 text-[15px] font-medium text-ms-on-accent"
                    onClick={() => void runAction(() => releaseQuarantine(selected._id))}
                  >
                    Release
                  </button>
                )}
              </div>
              <h4 className="text-[16px] font-semibold text-ms-ink">Audit timeline</h4>
              <FileAuditTimeline fileAssetId={selected._id} refreshKey={refreshKey} />
            </>
          ) : (
            <p className="text-[16px] text-ms-muted">Select a file from the list.</p>
          )}
        </div>
      </div>

      {selectedIds.size > 0 && (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <button
            type="button"
            className="min-h-[40px] rounded-md border border-ms-line px-3 py-2 text-[15px] hover:bg-ms-sunk"
            onClick={() =>
              void runAction(() =>
                postBulkRecovery({
                  action: 'enqueue',
                  jobType: 'files.bulk.restore',
                  fileAssetIds: [...selectedIds],
                })
              )
            }
          >
            Bulk restore (async job)
          </button>
          <button
            type="button"
            className="min-h-[40px] rounded-md border border-ms-line px-3 py-2 text-[15px] hover:bg-ms-sunk"
            onClick={() =>
              void runAction(() =>
                postBulkRecovery({ action: 'zip_export', fileAssetIds: [...selectedIds] })
              )
            }
          >
            Bulk export bundle
          </button>
        </div>
      )}

      {message && (
        <p
          role="status"
          className={`text-[16px] ${
            message.toLowerCase().includes('fail')
              ? 'text-red-700'
              : 'text-ms-muted'
          }`}
        >
          {message}
        </p>
      )}

      <FileVersionRestoreDialog
        fileAssetId={selected?._id || null}
        open={versionOpen}
        onClose={() => setVersionOpen(false)}
        onRestored={bump}
      />
    </div>
  );
};

export default AdminRecoveryCenter;
