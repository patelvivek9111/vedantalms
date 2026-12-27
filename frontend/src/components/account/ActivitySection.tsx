import React, { useEffect, useState } from 'react';
import { format, isToday, isYesterday } from 'date-fns';
import { Monitor, Smartphone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getLoginActivity } from '../../services/api';
import { ms } from '../../styles/ms';
import { LoadingRows, LoadProblem, SectionHeading } from './accountUi';

type Activity = {
  _id: string;
  timestamp: string;
  ipAddress?: string;
  userAgent?: string;
  success: boolean;
  failureReason?: string | null;
};

const PAGE_SIZE = 20;

const PERIODS = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
  { days: 150, label: 'Last 5 months' },
];

// First match wins: Edge and Opera also call themselves Chrome, and Chrome also calls itself Safari.
const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser/, 'Samsung Internet'],
  [/Firefox|FxiOS/, 'Firefox'],
  [/Chrome|CriOS/, 'Chrome'],
  [/Safari/, 'Safari'],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'Chromebook'],
  [/Mac/, 'Mac'],
  [/Linux/, 'Linux'],
];
const find = (list: [RegExp, string][], agent: string) => list.find(([pattern]) => pattern.test(agent))?.[1];

/** "Chrome on Windows" */
export function deviceName(agent = ''): string {
  const browser = find(BROWSERS, agent);
  const system = find(SYSTEMS, agent);
  return browser && system ? `${browser} on ${system}` : browser || system || 'Unknown device';
}

const signInTime = (value: string) => {
  const date = new Date(value);
  const day = isToday(date) ? 'Today' : isYesterday(date) ? 'Yesterday' : format(date, 'd MMM yyyy');
  return `${day}, ${format(date, 'h:mm a')}`;
};

const failure = (activity: Activity) =>
  activity.failureReason === 'Invalid password'
    ? 'Wrong password'
    : activity.failureReason === 'Account suspended'
      ? 'Account suspended'
      : 'Failed';

export function ActivitySection() {
  const [query, setQuery] = useState({ days: 150, page: 1, attempt: 0 });
  const [result, setResult] = useState<{ rows: Activity[]; total: number; pages: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    getLoginActivity(query.page, PAGE_SIZE, query.days)
      .then(({ data }) => {
        if (!cancelled) setResult({ rows: data.data ?? [], total: data.pagination?.total ?? 0, pages: data.pagination?.pages ?? 1 });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const goTo = (page: number) => setQuery({ ...query, page });

  return (
    <section>
      <SectionHeading title="Recent login activity">
        Every time someone signed in, or tried to, with your account. If you don't recognise one,{' '}
        <Link to="/account?section=settings" className="p-0 font-semibold text-ms-accent underline underline-offset-2">
          change your password
        </Link>
        .
      </SectionHeading>

      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <select
          id="activity-filter"
          aria-label="Show activity from"
          value={query.days}
          onChange={(event) => setQuery({ ...query, days: Number(event.target.value), page: 1 })}
          className={`${ms.input} !mt-0 !w-auto cursor-pointer`}
        >
          {PERIODS.map(({ days, label }) => (
            <option key={days} value={days}>
              {label}
            </option>
          ))}
        </select>
        {result && result.rows.length > 0 && !failed && (
          <p className="text-[15px] tabular-nums text-ms-muted">
            Showing {result.rows.length} of {result.total} records
          </p>
        )}
      </div>

      {failed ? (
        <LoadProblem title="Your login activity didn't load" onRetry={() => setQuery({ ...query, attempt: query.attempt + 1 })} />
      ) : !result ? (
        <LoadingRows label="Loading login activity" />
      ) : result.rows.length === 0 ? (
        <div className="rounded-lg bg-ms-sunk px-6 py-8">
          <h3 className={ms.h3}>No login activity found</h3>
          <p className={`${ms.body} mt-1`}>Try a longer period.</p>
        </div>
      ) : (
        <ul
          aria-label="Login activity"
          aria-busy={loading}
          className={`${ms.sheet} divide-y divide-ms-line transition-opacity ${loading ? 'opacity-60' : ''}`}
        >
          {result.rows.map((activity) => {
            const Icon = /Mobile|Android|iPhone|iPad/.test(activity.userAgent ?? '') ? Smartphone : Monitor;
            return (
              <li key={activity._id} className="flex items-center gap-4 px-5 py-4 text-[16px] leading-snug sm:px-6">
                <Icon className="h-5 w-5 shrink-0 text-ms-muted" aria-hidden />
                <div className="min-w-0 flex-1 gap-4 sm:grid sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] sm:items-center">
                  <div className="min-w-0">
                    <p className="font-semibold">{deviceName(activity.userAgent)}</p>
                    <p className="break-all text-[15px] tabular-nums text-ms-muted">
                      {activity.ipAddress ? `IP address ${activity.ipAddress}` : 'IP address not recorded'}
                    </p>
                  </div>
                  <p className="mt-0.5 text-[15px] tabular-nums text-ms-muted sm:mt-0 sm:text-[16px]">{signInTime(activity.timestamp)}</p>
                </div>
                <p
                  className={`w-[88px] shrink-0 text-right text-[15px] sm:w-[140px] ${
                    activity.success ? 'text-ms-muted' : 'font-semibold text-red-700 dark:text-red-300'
                  }`}
                >
                  {activity.success ? 'Signed in' : failure(activity)}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {result && result.pages > 1 && !failed && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <button type="button" onClick={() => goTo(query.page - 1)} disabled={loading || query.page <= 1} className={`${ms.btnSecondary} disabled:opacity-50`}>
            Newer
          </button>
          <span className="text-[15px] tabular-nums text-ms-muted">
            Page {query.page} of {result.pages}
          </span>
          <button
            type="button"
            onClick={() => goTo(query.page + 1)}
            disabled={loading || query.page >= result.pages}
            className={`${ms.btnSecondary} disabled:opacity-50`}
          >
            Older
          </button>
        </div>
      )}
    </section>
  );
}
