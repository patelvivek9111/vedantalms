import React, { useState } from 'react';
import { ms } from '../../styles/ms';
import { FilePicker } from './FilePicker';
import { helpError, type RequestDetail } from './helpApi';
import { helpUi } from './helpUi';

type Props = {
  request: RequestDetail;
  onSend: (body: string, solved: boolean, files: File[]) => Promise<void>;
  allowFiles: boolean;
};

/** The reply box for the person who asked, signed in or using a private link. */
export function AskerReply({ request, onSend, allowFiles }: Props) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<'' | 'send' | 'solve'>('');
  const [error, setError] = useState('');
  const solved = request.status === 'solved';

  const send = async (markSolved: boolean) => {
    if (!markSolved && !body.trim()) {
      setError('Write a message first.');
      document.getElementById('reply')?.focus();
      return;
    }
    setBusy(markSolved ? 'solve' : 'send');
    setError('');
    try {
      await onSend(body.trim(), markSolved, files);
      setBody('');
      setFiles([]);
    } catch (err) {
      setError(helpError(err, 'We could not send that. Your text is still here, so please try again.'));
    } finally {
      setBusy('');
    }
  };

  return (
    <form
      className="mt-8"
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
      }}
    >
      <label htmlFor="reply" className={helpUi.h3}>
        {solved ? 'Still need help? Reply to open this again' : 'Add a reply'}
      </label>
      <textarea id="reply" rows={4} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} className={helpUi.field} />
      {allowFiles && (
        <div className="mt-4">
          <FilePicker files={files} onChange={setFiles} />
        </div>
      )}
      {error && (
        <p role="alert" className={`${helpUi.error} mt-3`}>
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={busy !== ''} className={helpUi.btn}>
          {busy === 'send' ? 'Sending…' : 'Send reply'}
        </button>
        {!solved && (
          <button type="button" disabled={busy !== ''} className={`${ms.btnSecondary} disabled:opacity-60`} onClick={() => void send(true)}>
            {busy === 'solve' ? 'Saving…' : 'Mark as solved'}
          </button>
        )}
      </div>
    </form>
  );
}
