import React, { useEffect, useState } from 'react';
import { fetchFileAuditTimeline } from '../../services/recoveryApi';
import { ErrorBanner, LoadingInline } from '../../design-system';

interface AuditActor {
  firstName?: string;
  lastName?: string;
  email?: string;
}

interface AuditEvent {
  _id?: string;
  action: string;
  severity?: string;
  createdAt?: string;
  actor?: AuditActor | string | null;
  actorName?: string;
  metadata?: { reason?: unknown };
  reason?: string;
  suspicious?: boolean;
}

interface TimelineResponse {
  success?: boolean;
  data?: { events?: AuditEvent[]; suspicious?: AuditEvent[] };
}

const LOAD_ERROR = 'Could not load the audit timeline.';

function actorLabel(event: AuditEvent): string {
  if (event.actorName) return event.actorName;
  const actor = event.actor;
  if (!actor || typeof actor === 'string') return '';
  const name = [actor.firstName, actor.lastName].filter(Boolean).join(' ').trim();
  return name || actor.email || '';
}

function eventReason(event: AuditEvent): string {
  if (typeof event.reason === 'string' && event.reason.trim()) return event.reason.trim();
  const reason = event.metadata?.reason;
  return typeof reason === 'string' ? reason.trim() : '';
}

function eventIsSuspicious(event: AuditEvent): boolean {
  if (event.suspicious) return true;
  if (event.severity === 'critical') return true;
  return /suspicious|unsafe|ferpa/i.test(event.action || '');
}

function formatWhen(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString();
}

function withSuspicious(events: AuditEvent[], suspicious: AuditEvent[]): AuditEvent[] {
  const flagged = new Set(suspicious.map((event) => event._id).filter((id): id is string => Boolean(id)));
  const seen = new Set(events.map((event) => event._id).filter((id): id is string => Boolean(id)));
  const merged = events.map((event) =>
    event._id && flagged.has(event._id) ? { ...event, suspicious: true } : event
  );
  for (const event of suspicious) {
    if (!event._id || !seen.has(event._id)) merged.push({ ...event, suspicious: true });
  }
  return merged;
}

const FileAuditTimeline: React.FC<{ fileAssetId: string | null; refreshKey?: number }> = ({
  fileAssetId,
  refreshKey = 0,
}) => {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${fileAssetId || ''}:${refreshKey}:${attempt}`;
  const [seenKey, setSeenKey] = useState(requestKey);

  if (seenKey !== requestKey) {
    setSeenKey(requestKey);
    setEvents([]);
    setError('');
    setLoading(Boolean(fileAssetId));
  }

  useEffect(() => {
    if (!fileAssetId) return undefined;

    let cancelled = false;
    setLoading(true);
    setError('');

    void (async () => {
      try {
        const res = (await fetchFileAuditTimeline(fileAssetId)) as TimelineResponse;
        if (cancelled) return;
        const payload = res?.data;
        const list = Array.isArray(payload?.events) ? payload.events : [];
        if (res?.success) {
          setEvents(withSuspicious(list, Array.isArray(payload?.suspicious) ? payload.suspicious : []));
        } else {
          setEvents([]);
          setError(LOAD_ERROR);
        }
      } catch {
        if (!cancelled) {
          setEvents([]);
          setError(LOAD_ERROR);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [fileAssetId, refreshKey, attempt]);

  if (!fileAssetId) return <p className="text-sm text-gray-500">Select a file to view audit history.</p>;
  if (loading) return <LoadingInline label="Loading audit timeline…" />;
  if (error) return <ErrorBanner message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!events.length) return <p className="text-sm text-gray-500">No audit events recorded.</p>;

  return (
    <ul className="space-y-2 max-h-64 overflow-y-auto text-xs" aria-label="File audit timeline">
      {events.map((event, index) => {
        const suspicious = eventIsSuspicious(event);
        const who = actorLabel(event);
        const reason = eventReason(event);
        const when = formatWhen(event.createdAt);
        return (
          <li
            key={event._id || index}
            className={`border-l-2 pl-2 py-1 ${suspicious ? 'border-red-500' : 'border-indigo-400'}`}
          >
            <span className="font-medium text-gray-800 dark:text-gray-200">{event.action}</span>
            {event.severity && <span className="ml-2 text-gray-500">({event.severity})</span>}
            {suspicious && <span className="ml-2 text-red-600 dark:text-red-400">Suspicious</span>}
            {who && <div className="text-gray-600 dark:text-gray-300">{who}</div>}
            {reason && <div className="text-gray-600 dark:text-gray-300">{reason}</div>}
            {when && <div className="text-gray-500">{when}</div>}
          </li>
        );
      })}
    </ul>
  );
};

export default FileAuditTimeline;
