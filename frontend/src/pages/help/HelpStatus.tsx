import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { formatDay, formatDayTime, helpApi, NOTICE_STATE, type ServiceStatus, type StatusNotice } from './helpApi';
import { helpUi } from './helpUi';
import { useTitle } from './HelpLayout';

type Check =
  | { state: 'checking' }
  | { state: 'done'; status: ServiceStatus; seconds: number }
  | { state: 'maintenance' }
  | { state: 'failed'; offline: boolean };

const Dot = ({ ok }: { ok: boolean | null }) => (
  <span
    aria-hidden
    className={`h-2.5 w-2.5 shrink-0 rounded-full ${ok === null ? 'bg-ms-line' : ok ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-red-600 dark:bg-red-400'}`}
  />
);

const NoticeItem = ({ notice }: { notice: StatusNotice }) => (
  <li className="border-b border-ms-line px-5 py-5 last:border-0 sm:px-7">
    <h3 className={helpUi.h3}>{notice.title}</h3>
    <p className={`${ms.small} mt-0.5`}>
      {NOTICE_STATE[notice.state]}. {notice.state === 'planned' ? 'Starts' : 'Started'} {formatDayTime(notice.startsAt)}.
      {notice.resolvedAt ? ` Fixed ${formatDayTime(notice.resolvedAt)}.` : ` Updated ${formatDayTime(notice.updatedAt)}.`}
    </p>
    <p className={`${helpUi.text} mt-2 max-w-[68ch] whitespace-pre-line`}>{notice.message}</p>
  </li>
);

/** A live check made from the reader's own browser, plus the notices MySl8te has posted. */
export function HelpStatus() {
  useTitle('Service status');
  const [check, setCheck] = useState<Check>({ state: 'checking' });
  const [slow, setSlow] = useState(false);

  const run = useCallback(async () => {
    setCheck({ state: 'checking' });
    const started = performance.now();
    try {
      const status = await helpApi.status();
      setCheck({ state: 'done', status, seconds: (performance.now() - started) / 1000 });
    } catch (err) {
      const code = (err as { response?: { status?: number } })?.response?.status;
      setCheck(code === 503 ? { state: 'maintenance' } : { state: 'failed', offline: navigator.onLine === false });
    }
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  useEffect(() => {
    setSlow(false);
    if (check.state !== 'checking') return undefined;
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [check.state]);

  const done = check.state === 'done' ? check : null;
  const working = done ? done.status.services.app && done.status.services.database : null;
  const headline =
    check.state === 'checking'
      ? 'Checking now…'
      : check.state === 'maintenance'
        ? 'MySl8te is closed for maintenance'
        : check.state === 'failed'
          ? check.offline
            ? 'You are offline'
            : 'We could not reach MySl8te'
          : !working
            ? 'MySl8te has a problem'
            : done && done.status.current.some((n) => n.state !== 'planned')
              ? 'MySl8te is running, with a known problem'
              : 'MySl8te is working';

  const row = 'flex items-center gap-3 border-t border-ms-line px-5 py-4 text-[17px] sm:px-7';
  return (
    <div className="max-w-[820px]">
      <h1 className={helpUi.h1}>Service status</h1>
      <div className={`${ms.sheet} mt-6`}>
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-7" aria-live="polite">
          <div>
            <p className={helpUi.h2}>{headline}</p>
            <p className={`${ms.small} mt-1`}>
              {check.state === 'checking' && (slow ? 'Still waiting. After a quiet period, MySl8te can take up to a minute to start.' : 'Asking the service from your browser.')}
              {check.state === 'failed' &&
                (check.offline ? 'Connect to the internet, then check again.' : 'Try opening another website. If that works, the problem is probably ours.')}
              {check.state === 'maintenance' && 'Work is being done on it. Try again later.'}
              {done && `Checked ${formatDayTime(done.status.checkedAt)}. It answered in ${done.seconds < 1 ? 'less than a second' : `${Math.round(done.seconds)} seconds`}.`}
            </p>
          </div>
          <button type="button" className={ms.btnSecondary} disabled={check.state === 'checking'} onClick={() => void run()}>
            Check again
          </button>
        </div>
        <ul>
          <li className={row}>
            <Dot ok={done ? done.status.services.app : check.state === 'failed' ? false : null} />
            <span className="flex-1">Website and app</span>
            <span className="text-ms-muted">{done ? 'Working' : check.state === 'failed' ? 'No answer' : check.state === 'maintenance' ? 'Closed' : 'Checking'}</span>
          </li>
          <li className={row}>
            <Dot ok={done ? done.status.services.database : null} />
            <span className="flex-1">Courses, grades and records</span>
            <span className="text-ms-muted">{done ? (done.status.services.database ? 'Working' : 'Not working') : check.state === 'checking' ? 'Checking' : 'Not known'}</span>
          </li>
        </ul>
      </div>

      {done && (
        <>
          <h2 className={`${helpUi.h2} mt-12`}>Current notices</h2>
          {done.status.current.length > 0 ? (
            <ul className={`${ms.sheet} mt-3`}>
              {done.status.current.map((n) => (
                <NoticeItem key={n.id} notice={n} />
              ))}
            </ul>
          ) : (
            <p className={`${ms.body} mt-2`}>There are no notices right now.</p>
          )}
          {done.status.past.length > 0 && (
            <>
              <h2 className={`${helpUi.h2} mt-12`}>Last 90 days</h2>
              <ul className="mt-3 border-t border-ms-line">
                {done.status.past.map((n) => (
                  <li key={n.id} className="border-b border-ms-line">
                    <details className="group">
                      <summary className="cursor-pointer py-3.5 text-[17px] text-ms-ink">
                        {n.title}
                        <span className="text-ms-muted"> · fixed {formatDay(n.resolvedAt ?? n.updatedAt)}</span>
                      </summary>
                      <p className={`${ms.body} max-w-[68ch] whitespace-pre-line pb-5 pl-4`}>{n.message}</p>
                    </details>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <p className={`${ms.body} mt-10`}>
        Still stuck while this says it is working? Read{' '}
        <Link to="/help/articles/page-not-loading" className={helpUi.link}>
          what to try when a page does not load
        </Link>
        .
      </p>
    </div>
  );
}
