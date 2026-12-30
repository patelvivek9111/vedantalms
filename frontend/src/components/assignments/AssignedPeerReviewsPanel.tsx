import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Users } from 'lucide-react';
import {
  displayName,
  fetchMyPeerReviews,
  type PeerReviewAllocation,
  type ReceivedPeerReview,
} from '../../services/peerReviewApi';
import { usePhoneDevice } from '../../utils/adminPhoneAccess';

type Props = {
  assignmentId: string;
  enabled?: boolean;
};

const AssignedPeerReviewsPanel: React.FC<Props> = ({ assignmentId, enabled = true }) => {
  const isPhone = usePhoneDevice();
  const [loading, setLoading] = useState(false);
  const [allocations, setAllocations] = useState<PeerReviewAllocation[]>([]);
  const [received, setReceived] = useState<ReceivedPeerReview[]>([]);
  const [mustSubmitFirst, setMustSubmitFirst] = useState(false);
  const [completionRule, setCompletionRule] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !assignmentId) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchMyPeerReviews(assignmentId);
        if (cancelled) return;
        setAllocations(data.allocations || []);
        setReceived(data.received || []);
        setMustSubmitFirst(Boolean(data.mustSubmitFirst));
        setCompletionRule(data.config?.completionRule || '');
      } catch (err: unknown) {
        const ax = err as { response?: { data?: { message?: string } }; message?: string };
        if (!cancelled) setError(ax.response?.data?.message || ax.message || 'Failed to load peer reviews');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [assignmentId, enabled]);

  if (!enabled) return null;

  return (
    <div
      className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/30"
      data-testid="assigned-peer-reviews"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300">
          <Users className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Assigned Peer Reviews
          </h3>
          {completionRule && (
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{completionRule}</p>
          )}
          {loading && <p className="mt-2 text-sm text-slate-500">Loading…</p>}
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          {!loading && !error && mustSubmitFirst && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Submit your own assignment first to access peer reviews.
            </p>
          )}
          {!loading && !error && !mustSubmitFirst && allocations.length === 0 && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              No peer reviews assigned to you yet. Your instructor will assign them.
            </p>
          )}
          {isPhone && allocations.length > 0 && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Peer reviews need a larger screen. Open them on a laptop or desktop.
            </p>
          )}
          {!isPhone && !loading && allocations.length > 0 && (
            <ul className="mt-3 space-y-2">
              {allocations.map((a) => (
                <li key={a._id}>
                  <Link
                    to={`/assignments/${assignmentId}/peer-reviews/${a._id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-indigo-200 bg-white px-3 py-2.5 text-sm font-medium text-indigo-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                  >
                    <span>
                      Review {displayName(a.user)}
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        {a.workflowState === 'completed' ? 'Completed' : 'Assigned'}
                      </span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {received.length > 0 && (
            <div className="mt-4" data-testid="received-peer-reviews">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Reviews of your work</h3>
              <ul className="mt-2 space-y-2">
                {received.map((r) => {
                  const points = Object.values(r.rubricAssessment || {})
                    .map((v) => Number(typeof v === 'object' && v ? (v as { points?: number }).points : v))
                    .filter((n) => Number.isFinite(n));
                  return (
                    <li
                      key={r._id}
                      className="rounded-lg border border-indigo-200 bg-white px-3 py-2.5 text-sm dark:border-indigo-800 dark:bg-slate-900"
                    >
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {r.reviewer}
                        {points.length > 0 ? (
                          <span className="ml-2 font-normal text-slate-500">
                            Rubric: {points.reduce((a, b) => a + b, 0)} points
                          </span>
                        ) : null}
                      </p>
                      {r.comments.map((c, i) => (
                        <p key={i} className="mt-1 whitespace-pre-line break-words text-slate-700 dark:text-slate-300">
                          {c.body}
                        </p>
                      ))}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AssignedPeerReviewsPanel;
