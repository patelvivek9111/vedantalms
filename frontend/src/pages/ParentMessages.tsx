import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPost, registrarUrl } from './registrar/registrarApi';
import { errorMessage } from './registrar/sisPeopleApi';
import type { Thread } from './parent/parentApi';
import { lms } from '../styles/lmsPage';

type StaffThread = Thread & {
  student: { firstName: string; lastName?: string; classLevel?: string; section?: string } | null;
  guardian: { firstName: string; lastName?: string; phone?: string } | null;
};

const api = {
  list: (unread?: boolean) => registrarGet<{ data: StaffThread[] }>('/api/sis/parent-messages', { unread: unread ? 'true' : undefined }),
  reply: (id: string, body: string) => registrarPost(`/api/sis/parent-messages/${id}`, { body }),
  update: async (id: string, body: { read?: boolean; closed?: boolean }) =>
    (await axios.patch(registrarUrl(`/api/sis/parent-messages/${id}`), body, { headers: registrarAuthHeaders() })).data,
};

/** Teachers (and the Office) read and answer messages from parents. */
export function ParentMessages() {
  const [rows, setRows] = useState<StaffThread[] | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api
      .list(unreadOnly)
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load messages')));
  }, [unreadOnly]);
  useEffect(load, [load]);

  const thread = rows?.find((t) => t._id === open) || null;
  const who = (t: StaffThread) =>
    `${t.guardian?.firstName || 'Parent'} · ${t.student?.firstName || ''}${t.student?.classLevel ? ` (${t.student.classLevel}${t.student.section ? `-${t.student.section}` : ''})` : ''}`;

  const openThread = (t: StaffThread) => {
    setOpen(t._id);
    setDraft('');
    if (t.unread) void api.update(t._id, { read: true }).then(load).catch(() => undefined);
  };
  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not do that'));
    }
  };

  return (
    <div className={lms.page}>
      <div>
        <h1 className={lms.title}>Messages from parents</h1>
        <p className={lms.subtitle}>Replies from families about their children. Unread threads stay at the top of your list.</p>
      </div>
      {error && <div className={lms.alertError}>{error}</div>}
      {!thread && (
        <>
          <label className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
            />
            Unread only
          </label>
          <ul className={lms.list}>
            {rows && !rows.length && <li className={lms.empty}>No messages yet.</li>}
            {rows?.map((t) => (
              <li key={t._id}>
                <button
                  type="button"
                  className={`${lms.listItem} flex w-full items-start justify-between gap-3 text-left transition hover:bg-gray-50 dark:hover:bg-gray-800/80`}
                  onClick={() => openThread(t)}
                >
                  <span className="min-w-0">
                    <span className={`block truncate text-sm text-gray-900 dark:text-gray-100 ${t.unread ? 'font-semibold' : 'font-medium'}`}>
                      {t.unread && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-blue-600 align-middle" aria-hidden />}
                      {t.subject}
                    </span>
                    <span className={`${lms.muted} mt-0.5 block text-xs`}>{who(t)}</span>
                  </span>
                  <span className={`${lms.muted} shrink-0 text-xs`}>
                    {t.closed ? 'Closed · ' : ''}
                    {new Date(t.lastMessageAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {thread && (
        <div className={`${lms.card} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className={lms.cardAction} onClick={() => setOpen(null)}>
              ← All messages
            </button>
            <button type="button" className={lms.btnGhost} onClick={() => act(() => api.update(thread._id, { closed: !thread.closed }))}>
              {thread.closed ? 'Reopen' : 'Close conversation'}
            </button>
          </div>
          <div>
            <div className={lms.cardTitle}>{thread.subject}</div>
            <div className={`${lms.muted} mt-0.5`}>
              {who(thread)}
              {thread.guardian?.phone ? ` · ${thread.guardian.phone}` : ''}
            </div>
          </div>
          <ul className="space-y-2">
            {thread.messages.map((m) => (
              <li
                key={m._id}
                className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${
                  m.from === 'staff'
                    ? 'ml-auto bg-blue-50 text-gray-900 dark:bg-blue-950/40 dark:text-gray-100'
                    : 'bg-gray-100 text-gray-900 dark:bg-gray-700/60 dark:text-gray-100'
                }`}
              >
                <div className="whitespace-pre-wrap">{m.body}</div>
                <div className="mt-1 text-[10px] text-gray-500 dark:text-gray-400">
                  {m.from === 'staff' ? 'School' : 'Parent'} ·{' '}
                  {new Date(m.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </div>
              </li>
            ))}
          </ul>
          <textarea
            aria-label="Reply"
            className={`${lms.textarea} min-h-[80px] font-sans`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write a reply…"
          />
          <div className="flex justify-end">
            <button
              type="button"
              className={lms.btnPrimary}
              disabled={!draft.trim()}
              onClick={() => act(async () => (await api.reply(thread._id, draft), setDraft('')))}
            >
              Send reply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default ParentMessages;
