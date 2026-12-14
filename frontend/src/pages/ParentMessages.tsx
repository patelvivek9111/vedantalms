import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { ru } from './registrar/registrarUi';
import { registrarAuthHeaders, registrarGet, registrarPost, registrarUrl } from './registrar/registrarApi';
import { errorMessage } from './registrar/sisPeopleApi';
import type { Thread } from './parent/parentApi';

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
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <h1 className={ru.title}>Messages from parents</h1>
      {error && <div className={ru.alertError}>{error}</div>}
      {!thread && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} /> Unread only
          </label>
          <ul className={ru.list}>
            {rows && !rows.length && <li className={ru.empty}>No messages.</li>}
            {rows?.map((t) => (
              <li key={t._id}>
                <button className={`${ru.listItem} flex w-full justify-between gap-2 text-left`} onClick={() => openThread(t)}>
                  <span>
                    <span className={t.unread ? 'font-semibold' : ''}>{t.subject}</span>
                    <span className={`${ru.muted} block text-xs`}>{who(t)}</span>
                  </span>
                  <span className={ru.muted}>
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
        <div className={ru.card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button className={ru.cardAction} onClick={() => setOpen(null)}>
              ← All messages
            </button>
            <button className={ru.btnGhost} onClick={() => act(() => api.update(thread._id, { closed: !thread.closed }))}>
              {thread.closed ? 'Reopen' : 'Close conversation'}
            </button>
          </div>
          <div className={`${ru.cardTitle} mt-2`}>{thread.subject}</div>
          <div className={ru.muted}>
            {who(thread)}
            {thread.guardian?.phone ? ` · ${thread.guardian.phone}` : ''}
          </div>
          <ul className="mt-3 space-y-2">
            {thread.messages.map((m) => (
              <li key={m._id} className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.from === 'staff' ? 'ml-auto bg-sky-50 dark:bg-sky-950/40' : 'bg-slate-100 dark:bg-slate-800'}`}>
                <div className="whitespace-pre-wrap">{m.body}</div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {m.from === 'staff' ? 'School' : 'Parent'} · {new Date(m.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </div>
              </li>
            ))}
          </ul>
          <textarea aria-label="Reply" className={`${ru.input} mt-3 min-h-[80px]`} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="mt-2 flex justify-end">
            <button className={ru.btnPrimary} disabled={!draft.trim()} onClick={() => act(async () => (await api.reply(thread._id, draft), setDraft('')))}>
              Send reply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default ParentMessages;
