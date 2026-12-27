import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ErrorBanner, LoadingInline } from '../../design-system';
import { dismissJob, fetchOpsDashboard, retryJob } from '../../services/opsApi';
import { ms } from '../../styles/ms';

interface JobRow {
  _id: string;
  type: string;
  status: string;
  createdAt: string;
  error?: string;
}

interface WorkerStatus {
  mode: string;
  running: boolean;
  heartbeatAt?: string | null;
}

interface FileMetrics {
  integrity?: { orphanCandidateCount?: number; integrityFailureSignals?: number };
  security?: { unsafeFileCount?: number; failedUploadsLast7d?: number };
}

const formatJobType = (type: string) => type.replace(/\./g, ' · ');

const OpsDashboardPanel: React.FC = () => {
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [actionId, setActionId] = useState('');
  const [activeJobs, setActiveJobs] = useState<JobRow[]>([]);
  const [failedJobs, setFailedJobs] = useState<JobRow[]>([]);
  const [worker, setWorker] = useState<WorkerStatus | null>(null);
  const [fileMetrics, setFileMetrics] = useState<FileMetrics | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setInitialLoading(true);
    try {
      const res = await fetchOpsDashboard();
      if (res.success) {
        setActiveJobs(res.data.activeJobs || []);
        setFailedJobs(res.data.failedJobs || []);
        setWorker(res.data.worker || null);
        setFileMetrics(res.data.fileMetrics || null);
        setError('');
      } else if (!isRefresh) {
        setError('Could not load operations dashboard.');
      }
    } catch {
      setError('Could not load operations dashboard.');
    } finally {
      setInitialLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const handleRetry = async (jobId: string) => {
    setActionId(jobId);
    try {
      await retryJob(jobId);
      await load(true);
    } catch {
      setError('Retry failed. Check that Redis is reachable and try again.');
    } finally {
      setActionId('');
    }
  };

  const handleDismiss = async (jobId: string) => {
    setActionId(jobId);
    try {
      await dismissJob(jobId);
      await load(true);
    } catch {
      setError('Could not dismiss job.');
    } finally {
      setActionId('');
    }
  };

  if (initialLoading) {
    return (
      <div className="p-6">
        <LoadingInline label="Loading operations…" />
      </div>
    );
  }
  if (error && !activeJobs.length && !failedJobs.length) {
    return <ErrorBanner message={error} onRetry={() => void load(false)} />;
  }

  const jobs = [...activeJobs, ...failedJobs];
  const workerOk = worker?.running !== false;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[21px] font-semibold text-ms-ink">Operations</h2>
          <p className="mt-1 text-[16px] text-ms-muted">
            Background jobs and file health. Jobs run automatically with the API server.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          className={`${ms.btnSecondary} min-h-[44px] gap-1.5 px-4 py-2`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <p className="text-[16px] text-red-700" role="alert">{error}</p>
      )}

      <div
        className={`rounded-lg border px-4 py-3 text-[16px] ${
          workerOk
            ? 'border-green-200 bg-green-50 text-green-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <span className="font-medium">Job worker:</span>{' '}
        {workerOk ? 'Running' : 'Not running'}
        {worker?.mode ? ` (${worker.mode})` : ''}
      </div>

      <div className="grid divide-y divide-ms-line overflow-hidden rounded-lg border border-ms-line sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0">
        <Metric label="Orphan files" value={fileMetrics?.integrity?.orphanCandidateCount} />
        <Metric label="Integrity issues" value={fileMetrics?.integrity?.integrityFailureSignals} />
        <Metric label="Unsafe files" value={fileMetrics?.security?.unsafeFileCount} />
        <Metric label="Failed uploads (7d)" value={fileMetrics?.security?.failedUploadsLast7d} />
      </div>

      <div className="overflow-hidden rounded-lg border border-ms-line">
        <div className="border-b border-ms-line bg-ms-sunk px-4 py-2 text-[16px] font-semibold text-ms-ink">
          Background jobs ({jobs.length})
        </div>
        {jobs.length === 0 ? (
          <p className="px-4 py-3 text-[16px] text-ms-muted">No active or failed jobs.</p>
        ) : (
          <ul className="divide-y divide-ms-line">
            {jobs.map((j) => (
              <li key={j._id} className="space-y-1 px-4 py-3 text-[16px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[15px]">{formatJobType(j.type)}</span>
                  <span className="capitalize text-ms-muted">{j.status}</span>
                </div>
                {j.error && (
                  <p className="break-words text-[15px] text-red-700">{j.error}</p>
                )}
                {(j.status === 'failed' || j.status === 'pending') && (
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={actionId === j._id}
                      onClick={() => void handleRetry(j._id)}
                      className="rounded-md border border-ms-line px-3 py-1.5 text-[15px] hover:bg-ms-sunk disabled:opacity-50"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      disabled={actionId === j._id}
                      onClick={() => void handleDismiss(j._id)}
                      className="rounded-md border border-ms-line px-3 py-1.5 text-[15px] text-ms-muted hover:bg-ms-sunk disabled:opacity-50"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

function Metric({ label, value }: { label: string; value?: number }) {
  const missing = value == null || Number.isNaN(value);
  return (
    <div className="px-4 py-4">
      <p className="text-[15px] text-ms-muted">{label}</p>
      <p className="mt-1 text-[21px] font-semibold tabular-nums text-ms-ink">
        {missing ? 'Unavailable' : value}
      </p>
    </div>
  );
}

export default OpsDashboardPanel;
