import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { CertificateView } from '../exams/CertificateView';
import { inr } from '../fees/feesApi';
import { CERT_LABEL, Certificate, certificatesApi } from './certificatesApi';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { LeavingKind, LeavingSummary, leavingApi, personName } from './yearEndApi';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const DEFAULT_REASON: Record<LeavingKind, string> = { alumni: 'Completed studies at this school', transferred: '' };

function Item({ state, title, children, action }: { state: 'ok' | 'warn' | 'open'; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  const mark = { ok: 'bg-ms-accent text-ms-on-accent', warn: 'bg-amber-50 text-amber-900 ring-2 ring-amber-400', open: 'ring-2 ring-ms-line' }[state];
  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-4">
      <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[14px] font-bold ${mark}`} aria-hidden>
        {state === 'ok' ? '✓' : state === 'warn' ? '!' : ''}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[16px] font-semibold text-ms-ink">{title}</h3>
        <div className="text-[15px] text-ms-muted">{children}</div>
      </div>
      {action}
    </li>
  );
}

/** One student leaving: dues, books, certificates and closing the record together. */
export function StudentLeaving() {
  const { recordId = '' } = useParams();
  const { user } = useAuth();
  const isAdmin = String(user?.role) === 'admin';
  const [data, setData] = useState<LeavingSummary | null>(null);
  const [kind, setKind] = useState<LeavingKind>('transferred');
  const [form, setForm] = useState({ reason: '', leavingDate: today(), conduct: 'Good', firstAdmissionClass: '', feesPaidUpTo: '', games: '', remarks: '', overrideReason: '' });
  const [character, setCharacter] = useState(false);
  const [showing, setShowing] = useState<{ cert: Certificate; preview: boolean } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await leavingApi.get(recordId);
      setData(res.data);
      return res.data;
    } catch (err) {
      setError(errorMessage(err, 'Could not load this student'));
      return null;
    }
  }, [recordId]);

  useEffect(() => {
    void load().then((d) => {
      if (!d) return;
      setKind(d.suggested);
      setForm((f) => ({ ...f, reason: DEFAULT_REASON[d.suggested] }));
    });
  }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className={ru.page}>{error ? <div className={ru.alertError}>{error}</div> : <p className={ru.muted}>Loading…</p>}</div>;

  const { student: s, due, booksOut, tc } = data;
  const passedOut = s.status === 'alumni';
  const done = Boolean(tc) || !['enrolled', 'alumni'].includes(s.status);
  const place = [s.classLevel, s.section].filter(Boolean).join('-');

  if (showing)
    return (
      <div className={ru.page}>
        <div className="flex flex-wrap justify-between gap-2 print:hidden">
          <button type="button" className={ru.btnGhost} onClick={() => setShowing(null)}>
            ← {personName(s)}
          </button>
          {!showing.preview && (
            <button type="button" className={ru.btnPrimary} onClick={() => window.print()}>
              Print
            </button>
          )}
        </div>
        {showing.preview && <div className={`${ru.alertInfo} print:hidden`}>This is a preview. Nothing has been issued yet.</div>}
        <CertificateView cert={showing.cert} />
      </div>
    );

  const field = (key: keyof typeof form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={ru.label}>
      {label}
      <input className={ru.input} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} {...props} />
    </label>
  );
  const choose = (k: LeavingKind) => {
    // Keep a reason that staff typed; swap only the ready-made one.
    setForm((f) => (f.reason === DEFAULT_REASON[kind] ? { ...f, reason: DEFAULT_REASON[k] } : f));
    setKind(k);
  };
  const body = () => ({ kind, ...form, character: character && !data.character });
  const blockedByDues = due > 0 && !(isAdmin && form.overrideReason.trim());
  const open = (id: string) => void run(async () => setShowing({ cert: (await certificatesApi.get(id)).data, preview: false }));

  const close = () =>
    run(async () => {
      const { data: r } = await leavingApi.close(recordId, body());
      setNotice(
        `${personName(s)}’s record is closed. Transfer certificate ${r.tc.number} is ready to print.` +
          (r.tc.accessError ? ' Their login could not be turned off. Ask the school admin to suspend it in Users.' : '') +
          (r.characterError ? ` The character certificate was not issued: ${r.characterError}.` : r.character ? ` So is character certificate ${r.character.number}.` : '')
      );
      await load();
    });

  return (
    <div className={ru.page}>
      <Link to={`/registrar/records/${recordId}`} className={ru.link}>
        ← Student record
      </Link>
      <div>
        <h1 className={ru.title}>{done || passedOut ? `${s.firstName} has ${passedOut ? 'passed out' : 'left'}` : `${s.firstName} is leaving`}</h1>
        <p className={ru.subtitle}>
          {personName(s)}
          {place ? ` · Class ${place}` : ''} · {s.admissionNumber}
        </p>
      </div>
      {error && (
        <div className={ru.alertError} role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className={ru.alertOk} role="status">
          {notice}
        </div>
      )}

      {!done && !passedOut && (
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Why the student is leaving">
          {(
            [
              ['alumni', 'Passed out', 'Finished their last class here. Kept as alumni.'],
              ['transferred', 'Moving to another school', 'Leaving before the final class.'],
            ] as [LeavingKind, string, string][]
          ).map(([k, title, hint]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => choose(k)}
              className={`rounded-lg border bg-ms-page p-4 text-left ${kind === k ? 'border-ms-accent ring-1 ring-ms-accent' : 'border-ms-line hover:bg-ms-sunk'}`}
            >
              <span className="block text-[16px] font-semibold text-ms-ink">{title}</span>
              <span className="text-[15px] text-ms-muted">{hint}</span>
            </button>
          ))}
        </div>
      )}

      <ul className={ru.list}>
        <Item
          state={due > 0 ? 'warn' : 'ok'}
          title={due > 0 ? `Fees: ${inr(due)} still due` : 'Fees are clear'}
          action={
            due > 0 && !isAdmin && !done ? (
              <button
                type="button"
                className={ru.btnSecondary}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await leavingApi.askAccountant(recordId);
                    setNotice(`The accountant has been told that ${s.firstName} is leaving with ${inr(due)} due.`);
                  })
                }
              >
                Tell the accountant
              </button>
            ) : undefined
          }
        >
          {due > 0 && !done && (isAdmin ? field('overrideReason', 'Reason to let them leave with fees due', { placeholder: 'Leave empty until the fees are paid' }) : 'The accountant takes the payment. A school admin can allow leaving with dues.')}
        </Item>
        {booksOut !== null && (
          <Item state={booksOut ? 'warn' : 'ok'} title={booksOut ? `${booksOut} library ${booksOut === 1 ? 'book' : 'books'} not returned` : 'Library books returned'}>
            {booksOut > 0 && 'Collect them before handing over the certificate.'}
          </Item>
        )}
        <Item
          state={tc ? 'ok' : 'open'}
          title={tc ? `Transfer certificate ${tc.number}` : 'Transfer certificate'}
          action={
            tc ? (
              <button type="button" className={ru.btnSecondary} disabled={busy} onClick={() => open(tc._id)}>
                View and print
              </button>
            ) : !done ? (
              <button
                type="button"
                className={ru.btnSecondary}
                disabled={busy || !form.reason.trim()}
                onClick={() => void run(async () => setShowing({ cert: (await leavingApi.preview(recordId, body())).data, preview: true }))}
              >
                Preview
              </button>
            ) : undefined
          }
        >
          {!done && (
            <>
              <p>Name, class, attendance and subjects are filled in from the record.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {field('reason', 'Reason for leaving', { placeholder: 'Family moving to another city' })}
                {field('leavingDate', 'Leaving date', { type: 'date' })}
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-[15px] font-medium text-ms-accent">More details for the certificate</summary>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {field('conduct', 'Conduct')}
                  {field('firstAdmissionClass', 'Class at first admission')}
                  {field('feesPaidUpTo', 'Fees paid up to', { placeholder: 'March 2027' })}
                  {field('games', 'Games and activities')}
                  {field('remarks', 'Remarks')}
                </div>
              </details>
            </>
          )}
        </Item>
        {(!done || data.character) && (
          <Item
            state={data.character ? 'ok' : 'open'}
            title={data.character ? `Character certificate ${data.character.number}` : 'Character certificate'}
            action={
              data.character ? (
                <button type="button" className={ru.btnSecondary} disabled={busy} onClick={() => open(data.character!._id)}>
                  View and print
                </button>
              ) : undefined
            }
          >
            {!data.character && (
              <label className="flex min-h-[40px] items-center gap-2.5 text-[16px] text-ms-ink">
                <input type="checkbox" className="h-5 w-5" checked={character} onChange={(e) => setCharacter(e.target.checked)} />
                Issue one too
              </label>
            )}
          </Item>
        )}
      </ul>

      {!done && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={ru.btnPrimary} disabled={busy || blockedByDues || !form.reason.trim() || !form.leavingDate} onClick={() => void close()}>
            {busy ? 'Saving…' : passedOut ? 'Issue certificates' : 'Issue and close record'}
          </button>
          <p className="text-[15px] text-ms-muted">
            {blockedByDues
              ? isAdmin
                ? 'Opens when fees are cleared or you give a reason.'
                : 'Opens when fees are cleared or a school admin allows it.'
              : !form.reason.trim()
                ? 'Give the reason for leaving first.'
                : passedOut
                  ? `${s.firstName} stays marked as passed out. Their login and courses are turned off.`
                  : `${s.firstName} comes off the class register and is marked ${kind === 'alumni' ? 'passed out' : 'transferred'}. Their login and courses are turned off.`}
          </p>
        </div>
      )}
      {done && !tc && <p className={ru.muted}>This record is already closed. No transfer certificate was issued here. If one is needed, use {CERT_LABEL.tc} on the Certificates page.</p>}
    </div>
  );
}

export default StudentLeaving;
