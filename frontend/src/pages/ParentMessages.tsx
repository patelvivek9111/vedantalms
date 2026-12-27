import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { format } from 'date-fns';
import { ChevronLeft, Phone } from 'lucide-react';
import { registrarAuthHeaders, registrarGet, registrarPost, registrarUrl } from './registrar/registrarApi';
import { errorMessage } from './registrar/sisPeopleApi';
import type { Message, Thread } from './parent/parentApi';
import { useAuth } from '../contexts/AuthContext';
import { useMobileLayout } from '../hooks/useMobileLayout';
import MobileTopNav from '../components/common/MobileTopNav';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import PersonAvatar from '../components/inbox/PersonAvatar';
import { formatListDate } from '../components/inbox/inboxUtils';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

type StaffThread = Omit<Thread, 'messages'> & {
  messages: (Message & { authorId?: string })[];
  student: { firstName: string; lastName?: string; classLevel?: string; section?: string } | null;
  guardian: { firstName: string; lastName?: string; phone?: string } | null;
};

const api = {
  list: () => registrarGet<{ data: StaffThread[] }>('/api/sis/parent-messages'),
  reply: (id: string, body: string) => registrarPost(`/api/sis/parent-messages/${id}`, { body }),
  update: async (id: string, body: { read?: boolean; closed?: boolean }) =>
    (await axios.patch(registrarUrl(`/api/sis/parent-messages/${id}`), body, { headers: registrarAuthHeaders() })).data,
};

type Filter = 'all' | 'unread' | 'closed';

const FILTERS: { id: Filter; label: string; matches: (t: StaffThread) => boolean; empty: { title: string; text: string } }[] = [
  { id: 'all', label: 'All', matches: () => true, empty: { title: 'No messages yet', text: 'When a parent writes to you from the parent app, it appears here.' } },
  { id: 'unread', label: 'Unread', matches: (t) => t.unread, empty: { title: 'Nothing unread', text: 'You have read every message from parents.' } },
  { id: 'closed', label: 'Closed', matches: (t) => t.closed, empty: { title: 'Nothing closed', text: 'Conversations you close are listed here.' } },
];

const REPLY_MAX = 4000;
const REPLY_MAX_HEIGHT = 180;

const fullName = (person: { firstName?: string; lastName?: string } | null) =>
  // A parent login made without a surname stores a dash.
  [person?.firstName, person?.lastName].filter((part) => part && part !== '-').join(' ');
const parentName = (t: StaffThread) => fullName(t.guardian) || 'Parent';
const childName = (t: StaffThread) =>
  [fullName(t.student), [t.student?.classLevel, t.student?.section].filter(Boolean).join('-')].filter(Boolean).join(', ');
const matchesText = (t: StaffThread, text: string) =>
  [parentName(t), childName(t), t.subject, ...t.messages.map((m) => m.body)].some((value) => value.toLowerCase().includes(text));

/** Teachers (and the Office) read and answer messages from parents. */
export function ParentMessages() {
  const { user } = useAuth();
  const isDesktop = !useMobileLayout();
  const [rows, setRows] = useState<StaffThread[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  // One draft per conversation, so a half-written reply can't go to another parent.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState<{ id: string; text: string } | null>(null);
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      setRows((await api.list()).data);
    } catch (err) {
      setLoadError(errorMessage(err, 'Check your connection, then try again.'));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const text = search.trim().toLowerCase();
  const found = useMemo(() => (rows ?? []).filter((t) => !text || matchesText(t, text)), [rows, text]);
  const chosen = FILTERS.find((option) => option.id === filter)!;
  const shown = found.filter(chosen.matches);
  const thread = rows?.find((t) => t._id === openId) ?? null;

  // On a wide screen the newest conversation is already open. An unread one waits for a click,
  // so it isn't marked as read before anyone has looked at it.
  const settled = useRef(false);
  useEffect(() => {
    if (!rows || settled.current) return;
    settled.current = true;
    if (isDesktop && rows[0] && !rows[0].unread) setOpenId(rows[0]._id);
  }, [rows, isDesktop]);

  const openThread = (t: StaffThread) => {
    setOpenId(t._id);
    if (!t.unread) return;
    api
      .update(t._id, { read: true })
      .then(() => setRows((all) => all && all.map((row) => (row._id === t._id ? { ...row, unread: false } : row))))
      .catch(() => {
        // It stays unread and is tried again the next time it is opened.
      });
  };

  const act = async (id: string, change: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await change();
    } catch (err) {
      setActionError({ id, text: errorMessage(err, fallback) });
      return;
    } finally {
      setBusy(false);
    }
    await load();
  };

  const sendReply = (t: StaffThread) =>
    act(
      t._id,
      async () => {
        await api.reply(t._id, (drafts[t._id] ?? '').trim());
        setDrafts(({ [t._id]: _sent, ...rest }) => rest);
      },
      "Your reply wasn't sent. Try again."
    );

  const notice = (title: string, detail: string, action?: React.ReactNode, role?: 'alert') => (
    <div role={role} className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center">
      <p className={ms.h3}>{title}</p>
      <p className={`${ms.body} mt-1 max-w-[42ch]`}>{detail}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );

  let list: React.ReactNode;
  if (!rows && loadError) {
    list = notice(
      "Your messages didn't load",
      loadError,
      <button type="button" onClick={() => void load()} className={ms.btnPrimary}>
        Try again
      </button>,
      'alert'
    );
  } else if (!rows) {
    list = (
      <div role="status" aria-label="Loading messages" className="divide-y divide-ms-line">
        {[1, 2, 3, 4].map((row) => (
          <div key={row} className="flex animate-pulse gap-3 px-4 py-4 motion-reduce:animate-none">
            <span className="h-10 w-10 rounded-full bg-ms-sunk" />
            <span className="flex-1 space-y-2">
              <span className="block h-4 w-1/2 rounded bg-ms-sunk" />
              <span className="block h-4 w-4/5 rounded bg-ms-sunk" />
            </span>
          </div>
        ))}
      </div>
    );
  } else if (shown.length === 0) {
    list = text
      ? notice(
          'No messages match',
          'Try another name, class or word.',
          <button type="button" onClick={() => setSearch('')} className={ms.btnSecondary}>
            Clear search
          </button>
        )
      : notice(chosen.empty.title, chosen.empty.text);
  } else {
    list = (
      <ul aria-label="Conversations" className="min-h-0 flex-1 divide-y divide-ms-line lg:overflow-y-auto">
        {shown.map((t) => (
          <ThreadRow key={t._id} thread={t} open={t._id === openId} onOpen={() => openThread(t)} />
        ))}
      </ul>
    );
  }

  const pane = thread ? (
    <Conversation
      key={thread._id}
      thread={thread}
      userId={user?._id}
      draft={drafts[thread._id] ?? ''}
      busy={busy}
      error={actionError?.id === thread._id ? actionError.text : ''}
      onBack={() => setOpenId(null)}
      onDraftChange={(body) => setDrafts((all) => ({ ...all, [thread._id]: body }))}
      onSend={() => void sendReply(thread)}
      onToggleClosed={() =>
        void act(thread._id, () => api.update(thread._id, { closed: !thread.closed }), "That didn't work. Try again.")
      }
    />
  ) : (
    <p className="flex flex-1 items-center justify-center px-6 text-[16px] text-ms-muted">Choose a conversation to read it here</p>
  );

  // With nothing to list and nothing open, one message fills the sheet instead of two half-empty panes.
  const split = Boolean(thread) || shown.length > 0 || (!rows && !loadError);

  return (
    <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink">
      {(isDesktop || !thread) && (
        <>
          <MobileTopNav title="Messages from parents" leftAction="user" onLeftActionClick={() => setShowBurgerMenu(true)} />
          <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />
        </>
      )}

      <div className="mx-auto flex w-full max-w-[1440px] flex-col px-4 pb-8 pt-[88px] sm:px-6 lg:h-[calc(100dvh-2.5rem)] lg:min-h-[560px] lg:px-10 lg:pb-2 lg:pt-6">
        <div className="flex shrink-0 flex-col gap-x-6 gap-y-3 sm:flex-row sm:flex-wrap sm:items-center">
          <h1 className="ms-display hidden text-[36px] lg:block">Messages from parents</h1>
          <div role="group" aria-label="Show" className="flex gap-1">
            {FILTERS.map(({ id, label, matches }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={`shrink-0 rounded-md px-3 py-2.5 text-[16px] font-medium leading-none transition-colors ${
                  filter === id ? 'bg-ms-accent text-ms-on-accent' : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
                }`}
              >
                {label}
                {rows && <span className="ml-1.5 font-normal tabular-nums">{found.filter(matches).length}</span>}
              </button>
            ))}
          </div>
          <input
            type="search"
            aria-label="Search messages from parents"
            placeholder="Search parent, student or message"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`${ms.input} !mt-0 sm:ml-auto sm:max-w-[300px]`}
          />
        </div>

        {rows && loadError && (
          <p role="alert" className="mt-4 text-[16px] text-red-700 dark:text-red-300">
            This list may be out of date. {loadError}
          </p>
        )}

        <div className={`${ms.sheet} mt-4 flex min-h-0 flex-1`}>
          <section
            aria-label="Conversation list"
            className={`flex min-h-0 min-w-0 flex-1 flex-col ${split ? 'lg:w-[380px] lg:flex-none lg:border-r lg:border-ms-line xl:w-[420px]' : ''}`}
          >
            {list}
          </section>
          {split && isDesktop && (
            <section aria-label="Conversation" className="flex min-h-0 min-w-0 flex-1">
              {pane}
            </section>
          )}
        </div>
      </div>

      {!isDesktop && thread && (
        <section aria-label="Conversation" className="fixed inset-0 z-[140] flex h-dvh flex-col bg-ms-page">
          {pane}
        </section>
      )}
    </div>
  );
}

function ThreadRow({ thread: t, open, onOpen }: { thread: StaffThread; open: boolean; onOpen: () => void }) {
  const last = t.messages[t.messages.length - 1];
  return (
    <li className={`transition-colors ${open ? 'bg-ms-sunk' : 'hover:bg-ms-sunk/60'}`}>
      <button
        type="button"
        onClick={onOpen}
        aria-current={open ? 'true' : undefined}
        className="flex w-full items-start gap-3 px-4 py-4 text-left focus-visible:![outline-offset:-2px]"
      >
        <PersonAvatar person={t.guardian} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            {t.unread && (
              <span className="h-2 w-2 shrink-0 rounded-full bg-ms-accent">
                <span className="sr-only">Unread</span>
              </span>
            )}
            <span className={`min-w-0 flex-1 truncate text-[16px] leading-snug text-ms-ink ${t.unread ? 'font-bold' : 'font-medium'}`}>
              {parentName(t)}
            </span>
            <span className={`shrink-0 text-[14px] tabular-nums ${t.unread ? 'font-semibold text-ms-accent' : 'text-ms-muted'}`}>
              {formatListDate(t.lastMessageAt)}
            </span>
          </span>
          {childName(t) && <span className="block truncate text-[15px] leading-snug text-ms-muted">Parent of {childName(t)}</span>}
          <span className="mt-1.5 flex items-baseline gap-2">
            <span className={`min-w-0 flex-1 truncate text-[15px] leading-snug text-ms-ink ${t.unread ? 'font-semibold' : ''}`}>{t.subject}</span>
            {t.closed && <span className="shrink-0 text-[14px] text-ms-muted">Closed</span>}
          </span>
          {last && (
            <span className="block truncate text-[15px] leading-snug text-ms-muted">
              {last.from === 'staff' ? `School: ${last.body}` : last.body}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

type ConversationProps = {
  thread: StaffThread;
  userId?: string;
  draft: string;
  busy: boolean;
  error: string;
  onBack: () => void;
  onDraftChange: (body: string) => void;
  onSend: () => void;
  onToggleClosed: () => void;
};

function Conversation({ thread: t, userId, draft, busy, error, onBack, onDraftChange, onSend, onToggleClosed }: ConversationProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const phone = t.guardian?.phone;

  // The reply starts as one line and grows with the text, so the messages keep the space.
  useLayoutEffect(() => {
    const box = replyRef.current;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight + 2, REPLY_MAX_HEIGHT)}px`;
  }, [draft]);

  // Messages run oldest to newest, so start at the newest.
  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [t.messages.length]);

  const author = (m: StaffThread['messages'][number]) => {
    if (m.from === 'parent') return { name: parentName(t), person: t.guardian };
    const name = m.authorName || 'School';
    const [firstName, ...rest] = name.split(' ');
    return { name: userId && String(m.authorId) === String(userId) ? 'You' : name, person: { firstName, lastName: rest.join(' ') } };
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-ms-page">
      <header className="safe-area-inset-top shrink-0 border-b border-ms-line">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 py-2 pl-2 pr-4 lg:items-center lg:py-2.5 lg:pl-7 lg:pr-5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to conversations"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md !p-0 text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink lg:hidden"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden />
          </button>
          <div className="min-w-0 flex-1 py-0.5">
            <h2 className="break-words text-[19px] font-semibold leading-tight text-ms-ink">{t.subject}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-4 text-[15px] leading-snug text-ms-muted">
              <span className="min-w-0 break-words">
                {parentName(t)}
                {childName(t) && `, parent of ${childName(t)}`}
              </span>
              {phone && (
                <a
                  href={`tel:${phone}`}
                  className="inline-flex items-center gap-1.5 font-medium tabular-nums text-ms-accent underline-offset-4 hover:underline"
                >
                  <Phone className="h-4 w-4" aria-hidden />
                  {phone}
                </a>
              )}
            </p>
          </div>
          <button type="button" onClick={onToggleClosed} disabled={busy} className={`${ms.btnSecondary} !px-4 !py-2.5 disabled:opacity-60`}>
            {t.closed ? 'Reopen' : 'Mark as closed'}
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 lg:px-7">
        <ol aria-label="Messages" className="divide-y divide-ms-line">
          {t.messages.map((m) => {
            const { name, person } = author(m);
            return (
              <li key={m._id} className="flex gap-3.5 py-4">
                <PersonAvatar person={person} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-[16px] font-semibold text-ms-ink">{name}</span>
                    <time dateTime={m.at} className="text-[15px] text-ms-muted">
                      {format(new Date(m.at), "MMM d, yyyy 'at' h:mm aaa")}
                    </time>
                  </p>
                  <p className="mt-1 max-w-[70ch] whitespace-pre-line break-words text-[16px] leading-relaxed text-ms-ink">{m.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      <form
        className="safe-area-inset-bottom shrink-0 border-t border-ms-line"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && draft.trim()) onSend();
        }}
      >
        <div className="px-4 py-3 lg:px-7">
          {t.closed && <p className="mb-2 text-[15px] leading-snug text-ms-muted">This conversation is closed. Sending a reply opens it again.</p>}
          {error && (
            <p role="alert" className="mb-2 text-[16px] text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          <div className="flex items-end gap-3">
            <textarea
              ref={replyRef}
              aria-label="Reply"
              rows={1}
              maxLength={REPLY_MAX}
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              placeholder={`Write a reply to ${parentName(t)}`}
              className={`${ms.input} !mt-0 min-w-0 flex-1 resize-none`}
            />
            <button type="submit" disabled={busy || !draft.trim()} className={`${ms.btnPrimary} min-h-[46px] shrink-0`}>
              Send reply
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default ParentMessages;
