import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { ms } from '../../../styles/ms';
import {
  ARRIVED, DESK_STATUS, formatDayTime, helpApi, helpError, PRIORITIES, REQUEST_TOPICS, topicLabel, type DeskChange, type DeskChoices, type DeskList, type DeskQuery, type DeskRow, type DeskView,
} from '../helpApi';
import { helpUi } from '../helpUi';
import { WAITING_KEY } from '../WaitingCount';
import { DueTime, PriorityMark } from './DeskMarks';
import { rememberList } from './deskTrail';

const VIEWS: { id: DeskView; label: string; empty: string }[] = [
  { id: 'open', label: 'Needs a reply', empty: 'Nobody is waiting for a reply.' },
  { id: 'escalated', label: 'Passed on', empty: 'No school has passed a request on.' },
  { id: 'late', label: 'Late', empty: 'No reply is late.' },
  { id: 'unassigned', label: 'Nobody answering', empty: 'Every request that needs a reply has someone answering.' },
  { id: 'mine', label: 'Mine', empty: 'You are not answering any open requests.' },
  { id: 'waiting', label: 'Waiting for them', empty: 'No answered requests are still open.' },
  { id: 'platform', label: 'With MySl8te', empty: 'Nothing has been passed on to MySl8te.' },
  { id: 'solved', label: 'Solved', empty: 'No requests are solved yet.' },
  { id: 'all', label: 'All requests', empty: 'Nobody has asked for help yet.' },
];
const SORTS = [
  { id: 'due', label: 'Reply due first' },
  { id: 'priority', label: 'Highest priority' },
  { id: 'active', label: 'Latest activity' },
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
];
const FILTERS = ['topic', 'priority', 'assignee', 'tag', 'school'] as const;
const REFRESH_MS = 30_000;
const COLUMNS = 'lg:grid-cols-[minmax(0,1fr)_7rem_9rem_10.5rem]';
const check = 'h-[18px] w-[18px] shrink-0 cursor-pointer accent-[rgb(var(--ms-accent))]';
const select = `${helpUi.field} !mt-0`;

function Row({ row, platform, checked, onCheck, onOpen }: { row: DeskRow; platform: boolean; checked: boolean; onCheck: (on: boolean) => void; onOpen: () => void }) {
  return (
    <li className={`flex items-start border-b border-ms-line last:border-0 ${checked ? 'bg-ms-sunk' : ''}`}>
      <label className="flex shrink-0 cursor-pointer py-[18px] pl-4 pr-3 sm:pl-5">
        <input type="checkbox" className={check} checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select request ${row.number}`} />
      </label>
      <Link
        to={`/help/desk/${row.id}`}
        onClick={onOpen}
        className={`grid min-w-0 flex-1 gap-x-5 gap-y-1.5 py-3.5 pr-4 text-[16px] leading-snug transition-colors hover:bg-ms-sunk focus-visible:-outline-offset-2 sm:pr-5 ${COLUMNS}`}
      >
        <span className="min-w-0">
          <span className="block break-words font-semibold text-ms-ink">{row.subject}</span>
          <span className="mt-0.5 block break-words text-[15px] text-ms-muted">
            {row.number} · {row.from}
            {row.role && `, ${row.role.toLowerCase()}`}
            {platform && row.school ? `, ${row.school}` : ''} · {topicLabel(row.topic)}
          </span>
          {platform && row.escalatedBy && <span className="mt-0.5 block text-[15px] text-ms-muted">{ARRIVED[row.escalatedBy]}</span>}
          {row.tags.length > 0 && <span className="mt-0.5 block break-words text-[15px] text-ms-muted">Tags: {row.tags.join(', ')}</span>}
        </span>
        <span className="contents max-lg:flex max-lg:flex-wrap max-lg:gap-x-5 max-lg:gap-y-1 max-lg:text-[15px]">
          <PriorityMark priority={row.priority} />
          <span className={`min-w-0 break-words ${row.assignee ? 'text-ms-ink' : 'text-ms-muted'}`}>{row.assignee ?? 'Nobody yet'}</span>
          <span className="min-w-0">
            {row.dueAt ? <DueTime at={row.dueAt} /> : <span className="text-ms-ink">{DESK_STATUS[row.status]}</span>}
            <span className="block text-[15px] text-ms-muted max-lg:hidden">{formatDayTime(row.lastActivityAt)}</span>
          </span>
        </span>
      </Link>
    </li>
  );
}

function BulkBar({ count, staff, busy, onChange, onClear }: { count: number; staff: DeskChoices['staff']; busy: boolean; onChange: (c: DeskChange) => void; onClear: () => void }) {
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState('');
  const [tag, setTag] = useState('');
  const pick = 'min-h-11 min-w-0 rounded-md border border-ms-line bg-ms-page px-3 text-[16px] text-ms-ink max-sm:w-full';
  const nothing = !assignee && !priority && !tag.trim();
  return (
    <form
      aria-label="Change selected requests"
      className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-t-lg border-b border-ms-line bg-ms-sunk px-4 py-3 text-[16px] sm:px-5"
      onSubmit={(e) => {
        e.preventDefault();
        onChange({
          ...(assignee && { assigneeId: assignee === 'none' ? null : assignee }),
          ...(priority && { priority: priority as DeskChange['priority'] }),
          ...(tag.trim() && { addTag: tag.trim() }),
        });
      }}
    >
      <span className="w-full font-semibold tabular-nums">
        {count} selected
        <button type="button" className={`${helpUi.link} ml-4 min-h-8`} onClick={onClear}>
          Clear
        </button>
      </span>
      <select aria-label="Who answers" value={assignee} className={`${pick} sm:max-w-[12rem]`} onChange={(e) => setAssignee(e.target.value)}>
        <option value="">Keep who answers</option>
        <option value="none">Nobody</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <select aria-label="Priority" value={priority} className={pick} onChange={(e) => setPriority(e.target.value)}>
        <option value="">Keep priority</option>
        {PRIORITIES.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      <input aria-label="Tag to add" placeholder="Add a tag" maxLength={30} value={tag} onChange={(e) => setTag(e.target.value)} className={`${pick} sm:w-32`} />
      <button type="submit" disabled={busy || nothing} className={`${helpUi.btn} !py-3.5`}>
        {busy ? 'Saving…' : 'Apply'}
      </button>
      <button type="button" disabled={busy} className={`${ms.btnSecondary} !py-3.5 disabled:opacity-60`} onClick={() => onChange({ status: 'solved' })}>
        Mark solved
      </button>
    </form>
  );
}

export function DeskQueue({ platform }: { platform: boolean }) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS.find((v) => v.id === params.get('view')) ?? VIEWS[0]).id;
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const active = FILTERS.filter((f) => params.get(f));
  const [typed, setTyped] = useState(q);
  const [filtersOpen, setFiltersOpen] = useState(active.length > 0);
  const [list, setList] = useState<DeskList | null>(null);
  const [choices, setChoices] = useState<DeskChoices>({ staff: [], tags: [], schools: [] });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const asked = useRef(0);

  const query: DeskQuery = { view };
  for (const key of ['q', 'sort', 'page', ...FILTERS] as const) {
    const value = params.get(key);
    if (value) query[key] = value;
  }
  const queryKey = JSON.stringify(query);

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

  const load = useCallback(
    async (quiet = false) => {
      asked.current += 1;
      const mine = asked.current;
      if (!quiet) setLoading(true);
      try {
        const next = await helpApi.desk(JSON.parse(queryKey) as DeskQuery);
        if (mine !== asked.current) return;
        setList(next);
        void queryClient.invalidateQueries({ queryKey: WAITING_KEY });
        setError('');
      } catch (err) {
        // A failed refresh in the background leaves the list as it was.
        if (mine === asked.current && !quiet) setError(helpError(err, 'We could not load the requests.'));
      } finally {
        if (mine === asked.current) setLoading(false);
      }
    },
    [queryKey, queryClient]
  );

  useEffect(() => {
    setPicked(new Set());
    setNote('');
    void load();
    return () => {
      asked.current += 1;
    };
  }, [load]);

  useEffect(() => {
    helpApi.deskChoices().then(setChoices).catch(() => undefined);
  }, []);

  // New requests appear by themselves, but not while someone is choosing rows.
  useEffect(() => {
    if (picked.size > 0) return undefined;
    const refresh = () => document.visibilityState === 'visible' && void load(true);
    const timer = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load, picked.size]);

  const change = async (patch: DeskChange) => {
    setBusy(true);
    setNote('');
    try {
      const { done, failed } = await helpApi.deskBulk([...picked], patch);
      setPicked(new Set(failed.map((f) => f.id)));
      setNote(`${done} ${done === 1 ? 'request' : 'requests'} changed.${failed.length ? ` ${failed.length} could not be changed: ${failed[0].message}` : ''}`);
      await load(true);
      if (patch.addTag) helpApi.deskChoices().then(setChoices).catch(() => undefined);
    } catch (err) {
      setNote(helpError(err, 'We could not change these requests. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    setNote('');
    try {
      const url = URL.createObjectURL(await helpApi.deskExport(query));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'help-requests.csv';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setNote('We could not make the file. Please try again.');
    }
  };

  const views = VIEWS.filter((v) => v.id !== (platform ? 'platform' : 'escalated'));
  const rows = list?.requests ?? [];
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const narrowed = Boolean(q) || active.length > 0;
  const clearAll = () => {
    setTyped('');
    set({ q: '', ...Object.fromEntries(FILTERS.map((f) => [f, ''])) });
  };
  const filterSelect = (key: (typeof FILTERS)[number], label: string, all: string, options: { id: string; label: string }[]) => (
    <div key={key}>
      <label htmlFor={`f-${key}`} className={ms.label}>
        {label}
      </label>
      <select id={`f-${key}`} value={params.get(key) ?? ''} onChange={(e) => set({ [key]: e.target.value })} className={helpUi.field}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[190px_minmax(0,1fr)]">
      <nav aria-label="Lists of requests">
        <select aria-label="Show" value={view} onChange={(e) => set({ view: e.target.value, sort: '' })} className={`${select} font-semibold lg:hidden`}>
          {views.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
              {list?.counts[v.id] !== undefined ? ` (${list.counts[v.id]})` : ''}
            </option>
          ))}
        </select>
        <ul className="-ml-3 hidden lg:block">
          {views.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                aria-current={v.id === view ? 'true' : undefined}
                onClick={() => set({ view: v.id, sort: '' })}
                className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-md px-3 text-left text-[16px] transition-colors ${v.id === view ? 'bg-ms-sunk font-semibold text-ms-ink' : 'text-ms-muted hover:text-ms-ink'}`}
              >
                {v.label}
                <span className={`tabular-nums ${v.id === 'late' && list?.counts.late ? 'font-semibold text-red-700 dark:text-red-300' : ''}`}>{list?.counts[v.id] ?? ''}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="min-w-0">
        <div className="flex flex-wrap gap-3">
          <input
            type="search"
            aria-label="Search requests"
            placeholder="Search number, name, email or words"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className={`${select} min-w-0 !flex-[1_1_16rem] max-sm:!basis-full`}
          />
          <select aria-label="Sort by" value={list?.sort ?? params.get('sort') ?? 'due'} onChange={(e) => set({ sort: e.target.value })} className={`${select} min-w-0 !w-auto max-sm:flex-1`}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button type="button" aria-expanded={filtersOpen} aria-controls="desk-filters" onClick={() => setFiltersOpen(!filtersOpen)} className={`${ms.btnSecondary} !px-4`}>
            <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden />
            Filters{active.length > 0 ? ` (${active.length})` : ''}
          </button>
        </div>
        <div id="desk-filters" hidden={!filtersOpen} className="mt-4">
          <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
            {filterSelect('topic', 'Topic', 'All topics', REQUEST_TOPICS)}
            {filterSelect('priority', 'Priority', 'Any priority', PRIORITIES)}
            {filterSelect('assignee', 'Answering', 'Anyone', [{ id: 'none', label: 'Nobody yet' }, ...choices.staff.map((s) => ({ id: s.id, label: s.name }))])}
            {filterSelect('tag', 'Tag', 'Any tag', choices.tags.map((t) => ({ id: t, label: t })))}
            {platform && filterSelect('school', 'School', 'All schools', choices.schools.map((s) => ({ id: s.id, label: s.name })))}
          </div>
        </div>

        <div className="mt-5 flex min-h-8 flex-wrap items-center gap-x-5 text-[15px] text-ms-muted">
          <p aria-live="polite" className="tabular-nums">
            {note || (list && !error ? `${list.total.toLocaleString()} ${list.total === 1 ? 'request' : 'requests'}` : '')}
          </p>
          {narrowed && (
            <button type="button" className={`${helpUi.link} min-h-8`} onClick={clearAll}>
              Clear search and filters
            </button>
          )}
          {rows.length > 0 && (
            <button type="button" className={`${helpUi.link} ml-auto min-h-8`} onClick={() => void download()}>
              Download list
            </button>
          )}
        </div>

        {/* Not `ms.sheet`: its clipped corners would stop the selection bar from sticking. */}
        <div className="mt-2 rounded-lg border border-ms-line bg-ms-page" aria-busy={loading}>
          {picked.size > 0 && <BulkBar count={picked.size} staff={choices.staff} busy={busy} onChange={(c) => void change(c)} onClear={() => setPicked(new Set())} />}
          {error ? (
            <div className="px-5 py-6 sm:px-7">
              <p role="alert" className={helpUi.error}>
                {error}
              </p>
              <button type="button" className={`${helpUi.btnQuiet} mt-4`} onClick={() => void load()}>
                Try again
              </button>
            </div>
          ) : !list ? (
            <p className={`${ms.body} px-5 py-6 sm:px-7`}>Loading requests…</p>
          ) : rows.length === 0 ? (
            <p className={`${ms.body} px-5 py-8 sm:px-7`}>{narrowed ? 'No requests match. Try fewer words or filters.' : VIEWS.find((v) => v.id === view)!.empty}</p>
          ) : (
            <div className={`transition-opacity ${loading ? 'opacity-50' : ''}`}>
              <div className="flex items-center border-b border-ms-line text-[15px] text-ms-muted">
                <label className="flex shrink-0 cursor-pointer items-center gap-3 py-2.5 pl-4 pr-3 sm:pl-5">
                  <input type="checkbox" className={check} checked={allPicked} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} aria-label="Select every request on this page" />
                  <span className="lg:hidden">Select all</span>
                </label>
                <div aria-hidden className={`hidden min-w-0 flex-1 gap-x-5 pr-5 lg:grid ${COLUMNS}`}>
                  <span>Request</span>
                  <span>Priority</span>
                  <span>Answering</span>
                  <span>{['open', 'escalated', 'late', 'unassigned'].includes(list.view) ? 'Reply' : 'Status'}</span>
                </div>
              </div>
              <ul>
                {rows.map((r) => (
                  <Row
                    key={r.id}
                    row={r}
                    platform={platform}
                    checked={picked.has(r.id)}
                    onCheck={(on) =>
                      setPicked((old) => {
                        const next = new Set(old);
                        if (on) next.add(r.id);
                        else next.delete(r.id);
                        return next;
                      })
                    }
                    onOpen={() => rememberList({ search: params.toString(), ids: rows.map((x) => x.id) })}
                  />
                ))}
              </ul>
            </div>
          )}
        </div>
        {list && !error && list.pages > 1 && (
          <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-4 text-[16px]">
            <button type="button" className={`${helpUi.btnQuiet} disabled:opacity-50`} disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>
              Previous
            </button>
            <span className="tabular-nums text-ms-muted">
              Page {list.page.toLocaleString()} of {list.pages.toLocaleString()}
            </span>
            <button type="button" className={`${helpUi.btnQuiet} disabled:opacity-50`} disabled={page >= list.pages} onClick={() => set({ page: String(page + 1) })}>
              Next
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
