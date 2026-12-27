import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ms } from '../../styles/ms';
import { AUDIENCES, audienceForRole, topicsFor, type Audience, type Guide } from './guides';
import { searchGuides } from './guideSearch';
import { useTitle } from './HelpLayout';
import { SchoolContact } from './SchoolContact';
import { helpApi, NOTICE_STATE, type RequestSummary, type StatusNotice, type SupportSettings } from './helpApi';
import { helpUi } from './helpUi';

const GuideRow = ({ guide }: { guide: Guide }) => (
  <li className="border-b border-ms-line last:border-0">
    <Link to={`/help/articles/${guide.slug}`} className={`${ms.listRow} group`}>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold leading-snug text-ms-ink">{guide.title}</span>
        <span className="mt-0.5 block text-[15px] leading-normal text-ms-muted">{guide.summary}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-ms-muted transition-colors group-hover:text-ms-accent" aria-hidden />
    </Link>
  </li>
);

const isAudience = (value: string | null): value is Audience => AUDIENCES.some((a) => a.id === value);

export function HelpHome() {
  useTitle('Guides');
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get('q') ?? '';
  // The address changes a moment after each key, so the box keeps its own text or fast typing loses letters.
  const [query, setQuery] = useState(urlQuery);
  const fromTyping = Boolean((useLocation().state as { typed?: boolean } | null)?.typed);
  useEffect(() => {
    if (!fromTyping) setQuery(urlQuery);
  }, [urlQuery, fromTyping]);
  const chosen = params.get('for');
  const own = audienceForRole(user?.role);
  const audience: Audience | null = chosen === 'all' ? null : isAudience(chosen) ? chosen : own;

  const [notices, setNotices] = useState<StatusNotice[]>([]);
  const [settings, setSettings] = useState<SupportSettings | null>(null);
  const [requests, setRequests] = useState<RequestSummary[]>([]);
  const input = useRef<HTMLInputElement>(null);

  const userId = user?._id;
  useEffect(() => {
    let gone = false;
    // These are extras beside the guides, so a failure leaves them out instead of showing an error.
    helpApi.status().then((s) => !gone && setNotices(s.current)).catch(() => undefined);
    if (userId) {
      helpApi.settings().then((s) => !gone && setSettings(s)).catch(() => undefined);
      helpApi.mine().then((r) => !gone && setRequests(r.filter((x) => x.status !== 'solved'))).catch(() => undefined);
    }
    return () => {
      gone = true;
    };
  }, [userId]);

  const set = (key: 'q' | 'for', value: string) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true, state: { typed: true } }
    );

  const search = (text: string) => {
    setQuery(text);
    set('q', text);
  };

  const results = useMemo(() => searchGuides(query, audience), [query, audience]);
  const topics = useMemo(() => topicsFor(audience), [audience]);
  const searching = query.trim().length > 0;
  const replies = requests.filter((r) => r.status === 'waiting');

  return (
    <>
      <div className="max-w-[820px]">
        <h1 className={helpUi.h1}>What do you need help with?</h1>
        <form role="search" className="mt-6" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="help-search" className="sr-only">
            Search the guides
          </label>
          <div className={searching ? ms.sheet : ''}>
            <div className={`relative ${searching ? 'p-3' : ''}`}>
              <Search
                className={`pointer-events-none absolute top-1/2 h-5 w-5 -translate-y-1/2 text-ms-muted ${searching ? 'left-7' : 'left-4'}`}
                aria-hidden
              />
              <input
                id="help-search"
                ref={input}
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Try “reset password”"
                autoComplete="off"
                enterKeyHint="search"
                className={ms.searchInput}
              />
            </div>
            <div aria-live="polite" className={searching ? 'border-t border-ms-line' : ''}>
              {searching && results.length === 0 && (
                <p className={`${ms.small} px-5 py-5 sm:px-7`}>
                  No guide matches “{query.trim()}”. Try one or two simpler words, or{' '}
                  <Link to="/help/contact" state={{ subject: query.trim() }} className={helpUi.link}>
                    ask support
                  </Link>
                  .
                </p>
              )}
              {searching && results.length > 0 && (
                <>
                  <p className="sr-only">{results.length} guides found</p>
                  <ul>
                    {results.map((g) => (
                      <GuideRow key={g.slug} guide={g} />
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>
        </form>
      </div>

      {notices.map((n) => (
        <p key={n.id} className="mt-6 max-w-[820px] rounded-lg border border-amber-600/50 px-5 py-4 text-[16px] text-ms-ink">
          <span className="font-semibold">{NOTICE_STATE[n.state]}:</span> {n.title}.{' '}
          <Link to="/help/status" className={helpUi.link}>
            Read more
          </Link>
        </p>
      ))}

      <div className="mt-12 grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section aria-labelledby="all-guides" className="min-w-0">
          <h2 id="all-guides" className="sr-only">
            All guides
          </h2>
          <div role="group" aria-label="Show guides for" className={helpUi.tabs}>
            {[...AUDIENCES.map((a) => ({ id: a.id as string, label: a.label })), { id: 'all', label: 'All guides' }].map((a) => {
              const on = a.id === (audience ?? 'all');
              return (
                <button key={a.id} type="button" aria-pressed={on} className={helpUi.tab(on)} onClick={() => set('for', a.id)}>
                  {a.label}
                </button>
              );
            })}
          </div>
          <div className="mt-8 gap-x-12 md:columns-2">
            {topics.map((topic) => (
              <div key={topic.id} className="mb-10 break-inside-avoid">
                <h3 className={helpUi.h2}>{topic.label}</h3>
                <ul className="mt-2 border-t border-ms-line">
                  {topic.guides.map((g) => (
                    <li key={g.slug} className="border-b border-ms-line">
                      <Link
                        to={`/help/articles/${g.slug}`}
                        className="block py-2.5 text-[17px] leading-snug text-ms-accent underline-offset-4 hover:underline"
                      >
                        {g.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <aside className="space-y-10" aria-label="Talk to a person">
          {requests.length > 0 && (
            <div>
              <h2 className={helpUi.h2}>Your open requests</h2>
              <ul className="mt-2 border-t border-ms-line">
                {(replies.length > 0 ? replies : requests).slice(0, 3).map((r) => (
                  <li key={r.id} className="border-b border-ms-line py-3">
                    <Link to={`/help/requests/${r.id}`} className={helpUi.link}>
                      {r.subject}
                    </Link>
                    <p className={ms.small}>{r.status === 'waiting' ? 'You have a reply' : 'Waiting for a reply'}</p>
                  </li>
                ))}
              </ul>
              <Link to="/help/requests" className={`${helpUi.link} mt-3 inline-block text-[16px]`}>
                See all your requests
              </Link>
            </div>
          )}
          <SchoolContact settings={settings} />
          {user?.role !== 'platform_admin' && (
            <div>
              <h2 className={helpUi.h2}>Ask support</h2>
              <p className={`${ms.small} mb-4 mt-1.5 !text-[16px]`}>
                {user
                  ? 'Send a request and follow the reply here.'
                  : 'You can write to us without signing in, for example when you cannot get into your account.'}
              </p>
              <Link to="/help/contact" className={helpUi.btn}>
                Contact support
              </Link>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
