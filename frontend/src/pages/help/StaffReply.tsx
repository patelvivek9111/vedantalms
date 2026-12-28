import React, { useState } from 'react';
import { ms } from '../../styles/ms';
import { FilePicker } from './FilePicker';
import { helpApi, helpError, type RequestDetail } from './helpApi';
import { helpUi } from './helpUi';

/** Reply or internal note from the people answering. Text survives a failed send and a switch of mode. */
export function StaffReply({ request, onChange }: { request: RequestDetail; onChange: (r: RequestDetail) => void }) {
  const [internal, setInternal] = useState(false);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const who = request.requester?.name || 'this person';

  const send = async (solved: boolean) => {
    if (!body.trim()) {
      setError('Write a message first.');
      document.getElementById('staff-reply')?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      onChange(
        await helpApi.reply(request.id, internal ? { body: body.trim(), internal: true } : { body: body.trim(), status: solved ? 'solved' : 'waiting' }, files)
      );
      setBody('');
      setFiles([]);
    } catch (err) {
      setError(helpError(err, 'We could not send that. Your text is still here, so please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className={`${ms.sheet} mt-8`}
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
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
          rows={5}
          maxLength={5000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={internal ? 'Only the people answering can read this' : ''}
          className={`${helpUi.field} !mt-0`}
        />
        <div className="mt-4">
          <FilePicker files={files} onChange={setFiles} />
        </div>
        {error && (
          <p role="alert" className={`${helpUi.error} mt-3`}>
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={helpUi.btn}>
            {busy ? 'Sending…' : internal ? 'Save note' : 'Send reply'}
          </button>
          {!internal && request.status !== 'solved' && (
            <button type="button" disabled={busy} className={`${ms.btnSecondary} disabled:opacity-60`} onClick={() => void send(true)}>
              Send and mark solved
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
