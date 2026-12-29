import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import type { OfficeMenu } from './officeNav';
import { readQuery, searchOffice, type FoundStudent } from './officeJobs';
import { sisPeople } from './sisPeopleApi';

/** One box that finds students and jobs from any Office page. "/" puts the cursor in it. */
export function OfficeSearch({ menu, role }: { menu: OfficeMenu; role: string }) {
  const navigate = useNavigate();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  /** The students found, and the name they were found for. */
  const [found, setFound] = useState<{ who: string; rows: FoundStudent[]; failed?: boolean }>({ who: '', rows: [] });

  const canFind = menu.allowed.some((i) => i.id === 'records');
  const typed = text.trim();
  const who = canFind && typed.length >= 2 ? readQuery(typed).who : '';
  const looking = who !== found.who;

  useEffect(() => {
    if (!who) {
      setFound({ who: '', rows: [] });
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      sisPeople
        .list({ search: who, limit: 5 })
        .then((r) => !cancelled && setFound({ who, rows: r.data || [] }))
        .catch(() => !cancelled && setFound({ who, rows: [], failed: true }));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [who]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement | null;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || at?.isContentEditable || /^(input|textarea|select)$/i.test(at?.tagName || '')) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo(() => searchOffice(typed, menu, looking ? [] : found.rows, role), [typed, menu, looking, found, role]);
  const options =
    results.length || looking || typed.length < 2 ? results : [{ key: 'help', kind: 'Help' as const, label: `Search Help for “${typed}”`, detail: '', to: `/help?q=${encodeURIComponent(typed)}` }];
  const at = Math.min(active, options.length - 1);
  const show = open && typed.length >= 2;

  const go = (to: string) => {
    setText('');
    setOpen(false);
    setActive(0);
    input.current?.blur();
    navigate(to);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!options.length) return;
      e.preventDefault();
      setOpen(true);
      setActive((at + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (e.key === 'Escape') {
      if (show) setOpen(false);
      else setText('');
    } else if (e.key === 'Enter' && typed) {
      e.preventDefault();
      if (options[at]) go(options[at].to);
      else if (canFind) go(`/registrar/records?search=${encodeURIComponent(typed)}`);
    }
  };

  return (
    <div className="relative w-full max-w-2xl" role="search">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ms-muted" aria-hidden />
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={canFind ? 'Find a student or a job' : 'Find a job'}
        aria-expanded={show}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={show && options[at] ? `${id}-${at}` : undefined}
        autoComplete="off"
        className="h-12 w-full rounded-md border border-ms-line bg-ms-page pl-11 pr-4 text-[16px] text-ms-ink outline-none transition-colors placeholder:text-ms-muted/80 focus:border-ms-accent focus:ring-1 focus:ring-ms-accent focus-visible:!outline-none"
        placeholder={canFind ? 'Find a student, or a job like “transfer certificate”' : 'Find a job, like “terms”'}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {show && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 max-h-[70vh] overflow-y-auto rounded-lg border border-ms-line bg-ms-page shadow-lg">
          <ul id={`${id}-list`} role="listbox" aria-label="Results" className="divide-y divide-ms-line">
            {options.map((o, i) => (
              <li
                key={o.key}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === at}
                className={`flex min-h-[48px] cursor-pointer items-center justify-between gap-4 px-4 py-2.5 text-[16px] text-ms-ink ${i === at ? 'bg-ms-sunk' : ''}`}
                onMouseEnter={() => setActive(i)}
                // Keeps focus in the box, so the list is still open when the click lands.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(o.to)}
              >
                <span className="min-w-0">
                  <span className={o.kind === 'Student' ? 'font-semibold' : ''}>{o.label}</span>
                  {o.detail && ' '}
                  {o.detail && <span className="text-ms-muted">{o.detail}</span>}
                </span>
                <span className="shrink-0 text-[15px] text-ms-muted">{o.kind}</span>
              </li>
            ))}
          </ul>
          <p role="status" className={looking || found.failed ? 'px-4 py-3 text-[15px] text-ms-muted' : 'sr-only'}>
            {looking ? 'Looking for students…' : found.failed ? 'Could not search students just now.' : `${options.length} results`}
          </p>
        </div>
      )}
    </div>
  );
}
