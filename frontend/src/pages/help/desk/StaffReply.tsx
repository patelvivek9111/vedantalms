import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { ms } from '../../../styles/ms';
import { FilePicker } from '../FilePicker';
import { searchGuides } from '../guideSearch';
import { helpApi, helpError, type RequestDetail, type SavedReply } from '../helpApi';
import { helpUi } from '../helpUi';
import { fillReply } from './fillReply';

type Props = { request: RequestDetail; onChange: (r: RequestDetail) => void; onTyping: (typing: boolean) => void };
type Picker = '' | 'saved' | 'guide';

const TYPING_MS = 30_000;
const draftKey = (id: string) => `help-draft-${id}`;
const readDraft = (id: string) => {
  try {
    return sessionStorage.getItem(draftKey(id)) ?? '';
  } catch {
    return '';
  }
};

/** Reply or internal note from the people answering. Text survives a failed send, a reload and a switch of mode. */
export function StaffReply({ request, onChange, onTyping }: Props) {
  const { user } = useAuth();
  const [internal, setInternal] = useState(false);
  const [body, setBody] = useState(() => readDraft(request.id));
  const [files, setFiles] = useState<File[]>([]);
  const [picker, setPicker] = useState<Picker>('');
  const [find, setFind] = useState('');
  const [saved, setSaved] = useState<SavedReply[] | null>(null);
  const [usedReply, setUsedReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const who = request.requester?.name || 'this person';

  useEffect(() => {
    try {
      if (body) sessionStorage.setItem(draftKey(request.id), body);
      else sessionStorage.removeItem(draftKey(request.id));
    } catch {
      /* Without storage the draft lasts as long as the page. */
    }
  }, [body, request.id]);

  // An old draft left in the box is not the same as someone writing now.
  const stopped = useRef(0);
  const typed = (text: string) => {
    setBody(text);
    window.clearTimeout(stopped.current);
    onTyping(Boolean(text.trim()));
    stopped.current = window.setTimeout(() => onTyping(false), TYPING_MS);
  };
  useEffect(() => () => {
    window.clearTimeout(stopped.current);
    onTyping(false);
  }, [onTyping]);

  useEffect(() => {
    if (picker !== 'saved') return;
    helpApi
      .savedReplies()
      .then(setSaved)
      .catch((err) => setError(helpError(err, 'We could not load the saved replies.')));
  }, [picker]);

  const insert = (text: string) => {
    const at = box.current?.selectionStart ?? body.length;
    const before = body.slice(0, at);
    const gap = before && !/\s$/.test(before) ? '\n\n' : '';
    setBody((before + gap + text + body.slice(at)).slice(0, 5000));
    setPicker('');
    setFind('');
    window.setTimeout(() => {
      const end = before.length + gap.length + text.length;
      box.current?.focus();
      box.current?.setSelectionRange(end, end);
    }, 0);
  };

  const send = async (solved: boolean) => {
    if (busy) return;
    if (!body.trim()) {
      setError('Write a message first.');
      box.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const fields = internal
        ? { body: body.trim(), internal: true }
        : { body: body.trim(), status: solved ? ('solved' as const) : ('waiting' as const), ...(usedReply && { savedReplyId: usedReply }) };
      onChange(await helpApi.reply(request.id, fields, files));
      setBody('');
      setFiles([]);
      setUsedReply('');
      onTyping(false);
    } catch (err) {
      setError(helpError(err, 'We could not send that. Your text is still here, so please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (next: Picker) => {
    setPicker(picker === next ? '' : next);
    setFind('');
  };
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const replies = (saved ?? []).filter((r) => words.every((w) => `${r.title} ${r.body}`.toLowerCase().includes(w)));
  const guides = find.trim() ? searchGuides(find, null, 6) : [];
  const option = 'block w-full px-4 py-3 text-left text-[16px] transition-colors hover:bg-ms-sunk focus-visible:-outline-offset-2';

  return (
    <form
      className={`${ms.sheet} mt-8`}
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          void send(false);
        }
        if (e.key === 'Escape' && picker) {
          setPicker('');
          box.current?.focus();
        }
      }}
    >
      <div role="group" aria-label="Kind of message" className={`${helpUi.tabs} px-5 sm:px-7`}>
        {[false, true].map((value) => (
          <button key={String(value)} type="button" aria-pressed={internal === value} className={helpUi.tab(internal === value)} onClick={() => setInternal(value)}>
            {value ? 'Internal note' : `Reply to ${who}`}
          </button>
        ))}
      </div>
      <div className={`px-5 py-5 sm:px-7 ${internal ? 'bg-ms-gilt-soft' : ''}`}>
        <label htmlFor="staff-reply" className="sr-only">
          {internal ? 'Internal note' : `Reply to ${who}`}
        </label>
        <textarea
          id="staff-reply"
          ref={box}
          rows={6}
          maxLength={5000}
          value={body}
          onChange={(e) => typed(e.target.value)}
          placeholder={internal ? 'Only the people answering can read this' : ''}
          className={`${helpUi.field} !mt-0`}
        />
        <div className="mt-2 flex flex-wrap gap-x-6 text-[16px]">
          <button type="button" aria-expanded={picker === 'saved'} className={`${helpUi.link} min-h-11`} onClick={() => toggle('saved')}>
            Use a saved reply
          </button>
          <button type="button" aria-expanded={picker === 'guide'} className={`${helpUi.link} min-h-11`} onClick={() => toggle('guide')}>
            Add a guide
          </button>
        </div>
        {picker && (
          <div className={`${ms.sheet} mt-1`}>
            <div className="border-b border-ms-line p-3">
              <input
                autoFocus
                type="search"
                aria-label={picker === 'saved' ? 'Search saved replies' : 'Search the guides'}
                placeholder={picker === 'saved' ? 'Search saved replies' : 'Search the guides'}
                value={find}
                onChange={(e) => setFind(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.ctrlKey && !e.metaKey && e.preventDefault()}
                className={`${helpUi.field} !mt-0`}
              />
            </div>
            <ul className="max-h-72 overflow-y-auto">
              {picker === 'saved' &&
                replies.map((r) => (
                  <li key={r.id} className="border-b border-ms-line last:border-0">
                    <button
                      type="button"
                      className={option}
                      onClick={() => {
                        insert(fillReply(r.body, request, user?.firstName));
                        setUsedReply(r.id);
                      }}
                    >
                      <span className="block font-semibold">{r.title}</span>
                      <span className="line-clamp-2 text-[15px] text-ms-muted">{r.body}</span>
                    </button>
                  </li>
                ))}
              {picker === 'guide' &&
                guides.map((g) => (
                  <li key={g.slug} className="border-b border-ms-line last:border-0">
                    <button type="button" className={option} onClick={() => insert(`${g.title}: ${window.location.origin}/help/articles/${g.slug}`)}>
                      <span className="block font-semibold">{g.title}</span>
                      <span className="text-[15px] text-ms-muted">{g.summary}</span>
                    </button>
                  </li>
                ))}
            </ul>
            {picker === 'saved' && replies.length === 0 && (
              <p className={`${ms.small} px-4 py-4 !text-[16px]`}>
                {!saved ? 'Loading saved replies…' : saved.length === 0 ? 'No saved replies yet. Add them under Saved replies on the help desk.' : 'No saved reply matches.'}
              </p>
            )}
            {picker === 'guide' && guides.length === 0 && (
              <p className={`${ms.small} px-4 py-4 !text-[16px]`}>{find.trim() ? 'No guide matches.' : 'Type a word, such as “password”.'}</p>
            )}
          </div>
        )}
        <div className="mt-3">
          <FilePicker files={files} onChange={setFiles} />
        </div>
        {error && (
          <p role="alert" className={`${helpUi.error} mt-3`}>
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className={helpUi.btn}>
            {busy ? 'Sending…' : internal ? 'Save note' : 'Send reply'}
          </button>
          {!internal && request.status !== 'solved' && (
            <button type="button" disabled={busy} className={`${ms.btnSecondary} disabled:opacity-60`} onClick={() => void send(true)}>
              Send and mark solved
            </button>
          )}
          <span className={`${ms.small} max-md:hidden`}>Ctrl + Enter also sends</span>
        </div>
      </div>
    </form>
  );
}
