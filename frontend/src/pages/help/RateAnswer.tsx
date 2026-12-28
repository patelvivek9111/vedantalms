import React, { useState } from 'react';
import { ms } from '../../styles/ms';
import { helpError, type RequestDetail } from './helpApi';
import { helpUi } from './helpUi';

/** Asks whether a solved request was really solved, and takes a few words about it. */
export function RateAnswer({ request, onRate }: { request: RequestDetail; onRate: (body: { good: boolean; comment?: string }) => Promise<void> }) {
  const given = request.rating;
  const [comment, setComment] = useState(given?.comment ?? '');
  const [busy, setBusy] = useState(false);
  const [thanks, setThanks] = useState(false);
  const [error, setError] = useState('');

  const save = async (good: boolean, words?: string) => {
    setBusy(true);
    setError('');
    try {
      await onRate({ good, comment: words ?? comment });
      setThanks(words !== undefined);
    } catch (err) {
      setError(helpError(err, 'We could not save your answer. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="rate" className={`${ms.sheet} mt-8 px-5 py-5 sm:px-7`}>
      <h2 id="rate" className={helpUi.h3}>
        Did this solve your problem?
      </h2>
      <div role="group" aria-labelledby="rate" className="mt-3 flex gap-3">
        {[true, false].map((good) => (
          <button key={String(good)} type="button" disabled={busy} aria-pressed={given?.good === good} className={`${given?.good === good ? helpUi.btn : ms.btnSecondary} min-w-20`} onClick={() => void save(good)}>
            {good ? 'Yes' : 'No'}
          </button>
        ))}
      </div>
      {given && (
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save(given.good, comment.trim());
          }}
        >
          <label htmlFor="rate-comment" className={ms.label}>
            {given.good ? 'Anything we could do better?' : 'What was missing?'} <span className="font-normal text-ms-muted">(optional)</span>
          </label>
          <textarea id="rate-comment" rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} className={helpUi.field} />
          {!given.good && <p className={`${ms.small} mt-2`}>If you still need help, write a reply below. That opens the request again.</p>}
          <button type="submit" disabled={busy || !comment.trim()} className={`${ms.btnSecondary} mt-3 disabled:opacity-60`}>
            Send comment
          </button>
        </form>
      )}
      <p aria-live="polite" className={error ? `${helpUi.error} mt-3` : `${ms.small} mt-3 !text-[16px] empty:hidden`}>
        {error || (thanks ? 'Thank you. The people who answered can see this.' : '')}
      </p>
    </section>
  );
}
