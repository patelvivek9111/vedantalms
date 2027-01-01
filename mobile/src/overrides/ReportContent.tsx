import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ban, Flag, MoreHorizontal } from 'lucide-react';
import { toast } from 'react-toastify';
import { ms } from '@web/styles/ms';
import type { ReportContentProps } from '@web/components/safety/ReportContent';
import { block, report } from '../safetyApi';

const REASONS = ['Bullying or threats', 'Hate or abuse', 'Sexual content', 'Spam or a scam', 'Someone may be in danger', 'Something else'];

const plainText = (html: string) => (new DOMParser().parseFromString(html || '', 'text/html').body.textContent || '').trim();

const serverMessage = (error: unknown, fallback: string): string => {
  const data = (error as { response?: { data?: { message?: string; error?: string } } }).response?.data;
  return data?.message || data?.error || fallback;
};

const ROW = 'flex min-h-[56px] w-full items-center gap-4 px-5 text-left text-[17px] font-medium text-ms-ink active:bg-ms-sunk';

/** Report a message or post to the school, or stop messages from a person. */
export default function ReportContent({ kind, author, html }: ReportContentProps) {
  const [step, setStep] = useState<'closed' | 'menu' | 'report' | 'block'>('closed');
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sheet = useRef<HTMLDivElement>(null);
  const name = [author?.firstName, author?.lastName].filter(Boolean).join(' ') || 'this person';

  useEffect(() => {
    if (step !== 'closed') sheet.current?.focus();
  }, [step]);

  const show = (next: typeof step) => {
    setStep(next);
    setReason('');
    setDetails('');
    setError('');
  };

  const run = async (work: () => Promise<unknown>, done: string, problem: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
      toast.success(done);
      show('closed');
    } catch (failure) {
      setError(serverMessage(failure, problem));
    } finally {
      setBusy(false);
    }
  };

  const title = { closed: '', menu: name, report: `Report this ${kind}`, block: `Block ${name}?` }[step];

  return (
    <>
      <button
        type="button"
        onClick={() => show('menu')}
        aria-label={`Report or block ${name}`}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-gray-500 dark:text-gray-400"
      >
        <MoreHorizontal className="h-5 w-5" aria-hidden />
      </button>
      {step !== 'closed' &&
        createPortal(
          <div className="ms-theme ms-app fixed inset-0 z-[400] flex items-end bg-black/50" onClick={() => !busy && show('closed')}>
            <div
              ref={sheet}
              role="dialog"
              aria-modal="true"
              aria-label={title}
              tabIndex={-1}
              onClick={(event) => event.stopPropagation()}
              className="max-h-[88dvh] w-full overflow-y-auto rounded-t-2xl bg-ms-page pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-ms-ink outline-none"
            >
              <h2 className="px-5 pb-3 pt-5 text-[20px] font-semibold leading-snug">{title}</h2>

              {step === 'menu' && (
                <div className="divide-y divide-ms-line border-t border-ms-line">
                  <button type="button" className={ROW} onClick={() => show('report')}>
                    <Flag className="h-5 w-5 text-ms-muted" aria-hidden />
                    Report this {kind}
                  </button>
                  {kind === 'message' && author?._id && (
                    <button type="button" className={ROW} onClick={() => show('block')}>
                      <Ban className="h-5 w-5 text-ms-muted" aria-hidden />
                      Block {name}
                    </button>
                  )}
                </div>
              )}

              {step === 'report' && (
                <form
                  className="px-5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(
                      () => report({ kind, name, reason, details: details.trim(), quoted: plainText(html) }),
                      'Reported. Your school will look at it.',
                      "Your report wasn't sent. Check your connection, then try again."
                    );
                  }}
                >
                  <p className={ms.body}>Your school's help desk sees the {kind}, who wrote it and your name. {name} isn't told.</p>
                  <fieldset className="mt-4">
                    <legend className={ms.label}>What is wrong?</legend>
                    <div className="mt-1 divide-y divide-ms-line">
                      {REASONS.map((choice) => (
                        <label key={choice} className="flex min-h-[48px] items-center gap-3 text-[17px]">
                          <input
                            type="radio"
                            name="report-reason"
                            checked={reason === choice}
                            onChange={() => setReason(choice)}
                            className="h-5 w-5 accent-ms-accent"
                          />
                          {choice}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {reason === 'Someone may be in danger' && (
                    <p role="alert" className="mt-3 rounded-md bg-ms-sunk px-4 py-3 text-[16px] font-medium">
                      If it can't wait, call your local emergency number or tell an adult you trust now.
                    </p>
                  )}
                  <label className={`${ms.label} mt-4`}>
                    Anything else? (optional)
                    <textarea rows={3} maxLength={1000} value={details} onChange={(event) => setDetails(event.target.value)} className={ms.input} />
                  </label>
                  {error && (
                    <p role="alert" className="mt-3 text-[16px] text-red-700 dark:text-red-300">
                      {error}
                    </p>
                  )}
                  <button type="submit" disabled={!reason || busy} className={`${ms.btnPrimary} mt-5 w-full`}>
                    {busy ? 'Sending…' : 'Send report'}
                  </button>
                </form>
              )}

              {step === 'block' && (
                <div className="px-5">
                  <p className={ms.body}>
                    They can't message you, and you won't see what they write in group conversations. You can undo this in Account, under Settings.
                  </p>
                  {error && (
                    <p role="alert" className="mt-3 text-[16px] text-red-700 dark:text-red-300">
                      {error}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => block(author!._id!), `${name} is blocked.`, "That didn't work. Try again.")}
                    className={`${ms.btnPrimary} mt-5 w-full !bg-red-700 !text-white`}
                  >
                    {busy ? 'Blocking…' : 'Block'}
                  </button>
                </div>
              )}

              <div className="px-5 pt-3">
                <button type="button" disabled={busy} onClick={() => show('closed')} className={`${ms.btnSecondary} w-full`}>
                  Cancel
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
