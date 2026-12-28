import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { ms } from '../../styles/ms';
import { ASKER_STATUS, formatDayTime, helpApi, helpError, type MyRequests } from './helpApi';
import { helpUi } from './helpUi';
import { useTitle } from './HelpLayout';

const SHOW = [
  { id: '', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'solved', label: 'Solved' },
];
/** Search and filters only help once there is a list to look through. */
const TOOLS_FROM = 6;

export function HelpRequests() {
  useTitle('Your requests');
  const [params, setParams] = useSearchParams();
  const show = SHOW.find((x) => x.id === params.get('show'))?.id ?? '';
  const q = params.get('q') ?? '';
  const page = params.get('page') ?? '';
  const [typed, setTyped] = useState(q);
  const [list, setList] = useState<MyRequests | null>(null);
  const [error, setError] = useState('');

  const set = (patch: Record<string, string>) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        next.delete('page');
        Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
        return next;
      },
      { replace: true }
    );
  useEffect(() => {
    if (typed.trim() === q) return undefined;
    const timer = window.setTimeout(() => set({ q: typed.trim() }), 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only typing should start the timer
  }, [typed]);

  const load = useCallback(() => {
    let gone = false;
    setError('');
    helpApi
      .mine({ show, q, page })
      .then((r) => !gone && setList(r))
      .catch((err) => !gone && setError(helpError(err, 'We could not load your requests.')));
    return () => {
      gone = true;
    };
  }, [show, q, page]);
  useEffect(load, [load]);
  const rows = list?.requests ?? null;

  return (
    <div className="max-w-[820px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className={helpUi.h1}>Your requests</h1>
        {list && list.all > 0 && (
          <Link to="/help/contact" className={helpUi.btn}>
            Contact support
          </Link>
        )}
      </div>
      {list && list.all >= TOOLS_FROM && (
        <div className="mt-6">
          <div role="group" aria-label="Show requests" className={helpUi.tabs}>
            {SHOW.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === show} className={helpUi.tab(x.id === show)} onClick={() => set({ show: x.id })}>
                {x.label}
              </button>
            ))}
          </div>
          <input type="search" aria-label="Search your requests" placeholder="Search your requests" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${helpUi.field} !mt-4`} />
        </div>
      )}
      <div className={`${ms.sheet} mt-6`} aria-live="polite">
        {error ? (
          <div className="px-5 py-6 sm:px-7">
            <p className={helpUi.error}>{error}</p>
            <button type="button" onClick={() => void load()} className={`${helpUi.btnQuiet} mt-4`}>
              Try again
            </button>
          </div>
        ) : !rows ? (
          <p className={`${ms.body} px-5 py-6 sm:px-7`}>Loading your requests…</p>
        ) : rows.length === 0 && list!.all > 0 ? (
          <p className={`${ms.body} px-5 py-8 sm:px-7`}>No requests match.</p>
        ) : rows.length === 0 ? (
          <div className="px-5 py-8 sm:px-7">
            <p className={ms.body}>You have not asked for help yet. When you do, your requests and the replies stay here.</p>
            <Link to="/help/contact" className={`${helpUi.btn} mt-5`}>
              Contact support
            </Link>
          </div>
        ) : (
          <ul>
            {rows.map((r) => (
              <li key={r.id} className="border-b border-ms-line last:border-0">
                <Link to={`/help/requests/${r.id}`} className={`${ms.listRow} group`}>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[17px] font-semibold leading-snug">{r.subject}</span>
                    <span className="mt-0.5 block text-[15px] text-ms-muted">
                      <span className={r.status === 'waiting' ? 'font-semibold text-ms-ink' : ''}>{ASKER_STATUS[r.status]}</span>
                      {` · Number ${r.number} · ${formatDayTime(r.lastActivityAt)}`}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-ms-muted group-hover:text-ms-accent" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {list && list.pages > 1 && !error && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-4 text-[16px]">
          <button type="button" className={`${helpUi.btnQuiet} disabled:opacity-50`} disabled={list.page <= 1} onClick={() => set({ page: String(list.page - 1) })}>
            Previous
          </button>
          <span className="tabular-nums text-ms-muted">
            Page {list.page} of {list.pages}
          </span>
          <button type="button" className={`${helpUi.btnQuiet} disabled:opacity-50`} disabled={list.page >= list.pages} onClick={() => set({ page: String(list.page + 1) })}>
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
