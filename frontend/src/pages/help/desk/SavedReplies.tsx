import React, { useCallback, useEffect, useState } from 'react';
import { ms } from '../../../styles/ms';
import { helpApi, helpError, type SavedReply } from '../helpApi';
import { helpUi } from '../helpUi';
import { REPLY_WORDS } from './fillReply';

const EMPTY = { id: '', title: '', body: '' };

/** Answers the whole desk can reuse. The most used come first. */
export function SavedReplies() {
  const [rows, setRows] = useState<SavedReply[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [find, setFind] = useState('');
  const [confirming, setConfirming] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setRows(await helpApi.savedReplies());
    } catch (err) {
      setError(helpError(err, 'We could not load the saved replies.'));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (work: () => Promise<unknown>, reset: boolean) => {
    setBusy(true);
    setError('');
    try {
      await work();
      if (reset) setForm(EMPTY);
      setConfirming('');
      await load();
    } catch (err) {
      setError(helpError(err, 'We could not save that. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (rows ?? []).filter((r) => words.every((w) => `${r.title} ${r.body}`.toLowerCase().includes(w)));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-16 gap-y-10 lg:grid-cols-2">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          const body = { title: form.title, body: form.body };
          void run(() => (form.id ? helpApi.updateSavedReply(form.id, body) : helpApi.addSavedReply(body)), true);
        }}
      >
        <h2 className={helpUi.h2}>{form.id ? 'Change a saved reply' : 'New saved reply'}</h2>
        <p className={ms.body}>Write an answer once and use it again on any request. Everyone at your help desk can use it.</p>
        <div>
          <label htmlFor="saved-title" className={ms.label}>
            Name
          </label>
          <input id="saved-title" maxLength={100} placeholder="New password link sent" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={helpUi.field} />
        </div>
        <div>
          <label htmlFor="saved-body" className={ms.label}>
            Reply
          </label>
          <textarea id="saved-body" rows={8} maxLength={5000} aria-describedby="saved-words" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className={helpUi.field} />
          <dl id="saved-words" className={`${ms.small} mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1`}>
            {REPLY_WORDS.map((w) => (
              <React.Fragment key={w.word}>
                <dt className="font-medium text-ms-ink">{w.word}</dt>
                <dd>becomes the {w.means.replace(/^your/, 'answerer’s')}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
        {error && (
          <p role="alert" className={helpUi.error}>
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={helpUi.btn}>
            {form.id ? 'Save changes' : 'Save reply'}
          </button>
          {form.id && (
            <button type="button" className={ms.btnSecondary} onClick={() => setForm(EMPTY)}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <div>
        <h2 className={helpUi.h2}>Saved replies</h2>
        {rows && rows.length > 6 && (
          <input type="search" aria-label="Search saved replies" placeholder="Search saved replies" value={find} onChange={(e) => setFind(e.target.value)} className={`${helpUi.field} !mt-4`} />
        )}
        {!rows ? (
          <p className={`${ms.body} mt-3`}>{error ? '' : 'Loading saved replies…'}</p>
        ) : shown.length === 0 ? (
          <p className={`${ms.body} mt-3`}>{rows.length === 0 ? 'None yet. Start with the question you answer most often.' : 'No saved reply matches.'}</p>
        ) : (
          <ul className={`${ms.sheet} mt-4`}>
            {shown.map((r) => (
              <li key={r.id} className="border-b border-ms-line px-5 py-4 last:border-0">
                <p className={`${helpUi.h3} break-words`}>{r.title}</p>
                <p className="mt-1 line-clamp-3 whitespace-pre-line break-words text-[16px] text-ms-muted">{r.body}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-5 text-[16px]">
                  <button
                    type="button"
                    className={`${helpUi.link} min-h-10`}
                    aria-label={`Change ${r.title}`}
                    onClick={() => {
                      setForm({ id: r.id, title: r.title, body: r.body });
                      document.getElementById('saved-title')?.focus();
                    }}
                  >
                    Change
                  </button>
                  {confirming === r.id ? (
                    <>
                      <button type="button" disabled={busy} className="min-h-10 px-0 font-medium text-red-700 underline underline-offset-4 dark:text-red-300" onClick={() => void run(() => helpApi.removeSavedReply(r.id), form.id === r.id)}>
                        Delete for good
                      </button>
                      <button type="button" className={`${helpUi.link} min-h-10`} onClick={() => setConfirming('')}>
                        Keep it
                      </button>
                    </>
                  ) : (
                    <button type="button" className={`${helpUi.link} min-h-10`} aria-label={`Delete ${r.title}`} onClick={() => setConfirming(r.id)}>
                      Delete
                    </button>
                  )}
                  <span className={`${ms.small} ml-auto tabular-nums`}>{r.uses === 1 ? 'Used once' : `Used ${r.uses.toLocaleString()} times`}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
