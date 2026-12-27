import React, { useEffect, useState } from 'react';
import { fetchFileVersions, restoreFileVersion } from '../../services/recoveryApi';

interface VersionRow {
  _id: string;
  versionNumber?: number;
  isCurrentVersion?: boolean;
  createdAt?: string;
}

interface FileVersionRestoreDialogProps {
  fileAssetId: string | null;
  open: boolean;
  onClose: () => void;
  onRestored: () => void;
}

const FileVersionRestoreDialog: React.FC<FileVersionRestoreDialogProps> = ({
  fileAssetId,
  open,
  onClose,
  onRestored,
}) => {
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !fileAssetId) return;
    setLoading(true);
    void fetchFileVersions(fileAssetId)
      .then((res) => {
        if (res.success) {
          const prev = res.data?.versions || [];
          const cur = res.data?.current;
          setVersions(cur ? [cur, ...prev] : prev);
        }
      })
      .finally(() => setLoading(false));
  }, [open, fileAssetId]);

  if (!open || !fileAssetId) return null;

  const handleRestore = async (versionId: string) => {
    setBusy(true);
    try {
      await restoreFileVersion(fileAssetId, versionId);
      onRestored();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal>
      <div className="ms-theme ms-app w-full max-w-md rounded-lg border border-ms-line bg-ms-page p-5 text-ms-ink">
        <h3 className="text-[21px] font-semibold text-ms-ink">Restore version</h3>
        {loading ? (
          <p className="mt-2 text-[16px] text-ms-muted">Loading versions…</p>
        ) : (
          <ul className="mt-3 max-h-60 space-y-2 overflow-y-auto">
            {versions.map((v) => (
              <li key={v._id} className="flex items-center justify-between gap-2 text-[16px]">
                <span>
                  v{v.versionNumber ?? '?'}
                  {v.isCurrentVersion && ' (current)'}
                </span>
                {!v.isCurrentVersion && (
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-[40px] rounded-md px-3 text-[15px] font-medium text-ms-accent hover:bg-ms-sunk disabled:opacity-50"
                    onClick={() => void handleRestore(v._id)}
                  >
                    Restore
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-md border border-ms-line px-4 py-2 text-[15px] text-ms-ink hover:bg-ms-sunk"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default FileVersionRestoreDialog;
