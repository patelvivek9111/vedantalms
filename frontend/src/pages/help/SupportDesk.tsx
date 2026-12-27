import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { ms } from '../../styles/ms';
import { ContactDetailsForm, GuideFeedback, NoticeEditor } from './DeskTools';
import { DESK_STATUS, formatDayTime, helpApi, helpError, IMPACTS, REQUEST_TOPICS, type DeskList, type DeskView } from './helpApi';
import { helpUi } from './helpUi';
import { useTitle } from './HelpLayout';

const VIEWS: { id: DeskView; label: string; empty: string }[] = [
  { id: 'open', label: 'Needs a reply', empty: 'Nobody is waiting for a reply.' },
  { id: 'mine', label: 'Mine', empty: 'You are not answering any open requests.' },
  { id: 'waiting', label: 'Waiting for them', empty: 'No answered requests are still open.' },
  { id: 'platform', label: 'With MySl8te', empty: 'Nothing has been passed on to MySl8te.' },
  { id: 'solved', label: 'Solved', empty: 'No requests are solved yet.' },
];

function Queue({ platform }: { platform: boolean }) {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.find((v) => v.id === params.get('view')) ?? VIEWS[0]).id;
  const topic = params.get('topic') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const q = params.get('q') ?? '';
  const [typed, setTyped] = useState(q);
  const [list, setList] = useState<DeskList | null>(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);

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

  useEffect(() => {
    let gone = false;
    setError('');
    helpApi
      .desk({ view, q, topic, page })
      .then((d) => !gone && setList(d))
      .catch((err) => !gone && setError(helpError(err, 'We could not load the requests.')));
    return () => {
      gone = true;
    };
  }, [view, q, topic, page, again]);

  const views = VIEWS.filter((v) => !(platform && v.id === 'platform'));
  const current = VIEWS.find((v) => v.id === view)!;
  const stale = list && list.view !== view;

  return (
    <>
      <div role="group" aria-label="Show requests" className={helpUi.tabs}>
        {views.map((v) => (
          <button key={v.id} type="button" aria-pressed={v.id === view} className={helpUi.tab(v.id === view)} onClick={() => set({ view: v.id })}>
            {v.label}
            {v.id !== 'solved' && <span className="tabular-nums text-ms-muted">{list?.counts[v.id] ?? ''}</span>}
          </button>
        ))}
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_280px]">
        <input type="search" aria-label="Search requests" placeholder="Search by number, name, email or summary" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${helpUi.field} !mt-0`} />
        <select aria-label="Topic" value={topic} onChange={(e) => set({ topic: e.target.value })} className={`${helpUi.field} !mt-0`}>
          <option value="">All topics</option>
          {REQUEST_TOPICS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      <div className={`${ms.sheet} mt-5`} aria-live="polite">
        {error ? (
          <div className="px-5 py-6 sm:px-7">
            <p className={helpUi.error}>{error}</p>
            <button type="button" className={`${helpUi.btnQuiet} mt-4`} onClick={() => setAgain((n) => n + 1)}>
              Try again
            </button>
          </div>
        ) : !list || stale ? (
          <p className={`${ms.body} px-5 py-6 sm:px-7`}>Loading requests…</p>
        ) : list.requests.length === 0 ? (
          <p className={`${ms.body} px-5 py-8 sm:px-7`}>{q || topic ? 'No requests match. Try another word or topic.' : current.empty}</p>
        ) : (
          <ul>
            {list.requests.map((r) => (
              <li key={r.id} className="border-b border-ms-line last:border-0">
                <Link to={`/help/desk/${r.id}`} className={`${ms.listRow} !items-start !gap-x-6 max-md:flex-col max-md:!gap-y-1`}>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[17px] font-semibold leading-snug">{r.subject}</span>
                    <span className="mt-0.5 block text-[15px] text-ms-muted">
                      {r.from}, {r.role.toLowerCase()}
                      {platform && r.school ? `, ${r.school}` : ''} · Number {r.number}
                    </span>
                  </span>
                  <span className="shrink-0 text-[15px] leading-normal text-ms-muted md:w-56 md:text-right">
                    <span className="block text-ms-ink">
                      {view === 'mine' || view === 'platform' ? DESK_STATUS[r.status] : r.assignee ? `${r.assignee} is answering` : 'Nobody answering yet'}
                    </span>
                    {r.impact !== 'question' && <span className="font-medium text-ms-ink">{IMPACTS.find((i) => i.id === r.impact)?.short} · </span>}
                    {formatDayTime(r.lastActivityAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {list && !stale && list.pages > 1 && (
        <div className="mt-4 flex items-center justify-between gap-4 text-[16px]">
          <button type="button" className={`${helpUi.btnQuiet} disabled:opacity-50`} disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>
            Previous
          </button>
          <span className="tabular-nums text-ms-muted">
            Page {list.page} of {list.pages}
          </span>
          <button type="button" className={`${helpUi.btnQuiet} disabled:opacity-50`} disabled={page >= list.pages} onClick={() => set({ page: String(page + 1) })}>
            Next
          </button>
        </div>
      )}
    </>
  );
}

type Area = 'requests' | 'contact' | 'notices' | 'feedback';

export function SupportDesk() {
  useTitle('Help desk');
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const platform = user?.role === 'platform_admin';
  const areas: { id: Area; label: string }[] = platform
    ? [
        { id: 'requests', label: 'Requests' },
        { id: 'notices', label: 'Status notices' },
        { id: 'feedback', label: 'Guide feedback' },
      ]
    : [
        { id: 'requests', label: 'Requests' },
        { id: 'contact', label: 'Contact details' },
      ];
  const area = areas.find((a) => a.id === params.get('area'))?.id ?? 'requests';

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div>
          <h1 className={helpUi.h1}>Help desk</h1>
          <p className={`${ms.body} mt-2`}>{platform ? 'Requests that schools passed on, and requests from school admins.' : 'Requests from people at your school.'}</p>
        </div>
        <div role="group" aria-label="Help desk" className="flex flex-wrap gap-2">
          {areas.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={a.id === area}
              className={`min-h-11 rounded-md px-4 text-[16px] transition-colors ${a.id === area ? 'bg-ms-sunk font-semibold text-ms-ink' : 'text-ms-muted hover:text-ms-ink'}`}
              onClick={() => setParams(a.id === 'requests' ? {} : { area: a.id })}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-8">
        {area === 'requests' && <Queue platform={platform} />}
        {area === 'contact' && <ContactDetailsForm canEdit={user?.role === 'admin'} />}
        {area === 'notices' && <NoticeEditor />}
        {area === 'feedback' && <GuideFeedback />}
      </div>
    </>
  );
}
