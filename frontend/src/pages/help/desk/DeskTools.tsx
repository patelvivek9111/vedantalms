import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ms } from '../../../styles/ms';
import { findGuide } from '../guides';
import { formatDay, formatDayTime, helpApi, helpError, NOTICE_STATE, type FeedbackReport, type NoticeState, type StatusNotice, type SupportSettings } from '../helpApi';
import { helpUi } from '../helpUi';
import { SchoolContact } from '../SchoolContact';

const MAX_LINKS = 6;

/** What people at the school see on the help page. Admins edit it; office staff can read it. */
export function ContactDetailsForm({ canEdit }: { canEdit: boolean }) {
  const [form, setForm] = useState<SupportSettings | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    helpApi
      .settings()
      .then(setForm)
      .catch((err) => setMessage({ ok: false, text: helpError(err, 'We could not load the contact details.') }));
  }, []);

  if (!form) return <p className={message ? helpUi.error : ms.body}>{message?.text ?? 'Loading contact details…'}</p>;

  const set = (patch: Partial<SupportSettings>) => {
    setForm({ ...form, ...patch });
    setMessage(null);
  };
  const setLink = (i: number, patch: Partial<{ label: string; url: string }>) =>
    set({ links: form.links.map((l, n) => (n === i ? { ...l, ...patch } : l)) });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setForm(await helpApi.saveSettings(form));
      setMessage({ ok: true, text: 'Saved. People at your school see this on the help page now.' });
    } catch (err) {
      setMessage({ ok: false, text: helpError(err, 'We could not save these details. Please try again.') });
    } finally {
      setBusy(false);
    }
  };

  const fields: { key: 'contactName' | 'phone' | 'email' | 'hours'; label: string; placeholder: string; max: number; type?: string }[] = [
    { key: 'contactName', label: 'Name of the person or office', placeholder: 'School office', max: 120 },
    { key: 'phone', label: 'Phone', placeholder: '', max: 40, type: 'tel' },
    { key: 'email', label: 'Email', placeholder: '', max: 254, type: 'email' },
    { key: 'hours', label: 'Hours', placeholder: 'Monday to Friday, 9 am to 4 pm', max: 160 },
  ];
  const empty = !form.contactName && !form.phone && !form.email && !form.hours && !form.note && form.links.every((l) => !l.label);

  return (
    <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,720px)_minmax(240px,300px)] lg:justify-between">
      <form onSubmit={save} noValidate>
        <p className={`${ms.body} mb-6`}>
          {canEdit ? 'Everyone who signs in at your school sees these on the help page. Leave a box empty to hide it.' : 'A school admin can change these details.'}
        </p>
        <fieldset disabled={!canEdit} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            {fields.map((f) => (
              <div key={f.key}>
                <label htmlFor={f.key} className={ms.label}>
                  {f.label}
                </label>
                <input id={f.key} type={f.type ?? 'text'} maxLength={f.max} placeholder={f.placeholder} value={form[f.key]} onChange={(e) => set({ [f.key]: e.target.value })} className={helpUi.field} />
              </div>
            ))}
          </div>
          <div>
            <label htmlFor="note" className={ms.label}>
              Anything else people should know
            </label>
            <textarea id="note" rows={3} maxLength={600} value={form.note} onChange={(e) => set({ note: e.target.value })} className={helpUi.field} />
          </div>
          <div>
            <p className={ms.label}>Links</p>
            {form.links.map((l, i) => (
              <div key={i} className="mt-2 grid items-center gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
                <input aria-label={`Name of link ${i + 1}`} placeholder="Name" maxLength={80} value={l.label} onChange={(e) => setLink(i, { label: e.target.value })} className={`${helpUi.field} !mt-0`} />
                <input aria-label={`Address of link ${i + 1}`} placeholder="https://" maxLength={500} value={l.url} onChange={(e) => setLink(i, { url: e.target.value })} className={`${helpUi.field} !mt-0`} />
                {canEdit && (
                  <button type="button" className={`${helpUi.link} min-h-11 justify-self-start px-1`} onClick={() => set({ links: form.links.filter((_, n) => n !== i) })}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            {canEdit && form.links.length < MAX_LINKS && (
              <button type="button" className={`${ms.btnSecondary} mt-3`} onClick={() => set({ links: [...form.links, { label: '', url: '' }] })}>
                Add link
              </button>
            )}
          </div>
          {canEdit && (
            <button type="submit" disabled={busy} className={helpUi.btn}>
              {busy ? 'Saving…' : 'Save details'}
            </button>
          )}
        </fieldset>
        <p aria-live="polite" className={`mt-4 ${message?.ok ? 'text-[16px] font-medium text-emerald-700 dark:text-emerald-300' : helpUi.error}`}>
          {message?.text}
        </p>
      </form>
      <div>
        <p className={`${ms.small} mb-3`}>Preview</p>
        {empty ? <p className={ms.body}>Nothing shows on the help page yet.</p> : <SchoolContact settings={{ ...form, links: form.links.filter((l) => l.label && l.url) }} />}
      </div>
    </div>
  );
}

type NoticeForm = { id: string | null; title: string; message: string; state: NoticeState };
const NEW_NOTICE: NoticeForm = { id: null, title: '', message: '', state: 'investigating' };

/** MySl8te staff only: what the service status page says. */
export function NoticeEditor() {
  const [rows, setRows] = useState<StatusNotice[] | null>(null);
  const [form, setForm] = useState<NoticeForm>(NEW_NOTICE);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await helpApi.status();
      setRows([...s.current, ...s.past]);
    } catch (err) {
      setError(helpError(err, 'We could not load the notices.'));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      setForm(NEW_NOTICE);
      setConfirming('');
      await load();
    } catch (err) {
      setError(helpError(err, 'We could not save that. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          const body = { title: form.title, message: form.message, state: form.state };
          void run(() => (form.id ? helpApi.updateNotice(form.id, body) : helpApi.createNotice(body)));
        }}
      >
        <h2 className={helpUi.h2}>{form.id ? 'Update notice' : 'Post a notice'}</h2>
        <p className={ms.body}>Everyone can read notices, even without signing in. Say who is affected and what they should do.</p>
        <div>
          <label htmlFor="notice-title" className={ms.label}>
            Title
          </label>
          <input id="notice-title" maxLength={140} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={helpUi.field} />
        </div>
        <div>
          <label htmlFor="notice-message" className={ms.label}>
            Message
          </label>
          <textarea id="notice-message" rows={5} maxLength={1500} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className={helpUi.field} />
        </div>
        <div>
          <label htmlFor="notice-state" className={ms.label}>
            State
          </label>
          <select id="notice-state" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value as NoticeState })} className={helpUi.field}>
            {(Object.keys(NOTICE_STATE) as NoticeState[]).map((s) => (
              <option key={s} value={s}>
                {NOTICE_STATE[s]}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <p role="alert" className={helpUi.error}>
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={helpUi.btn}>
            {form.id ? 'Save notice' : 'Post notice'}
          </button>
          {form.id && (
            <button type="button" className={ms.btnSecondary} onClick={() => setForm(NEW_NOTICE)}>
              Cancel
            </button>
          )}
        </div>
      </form>
      <div>
        <h2 className={helpUi.h2}>Notices from the last 90 days</h2>
        {!rows ? (
          <p className={`${ms.body} mt-3`}>Loading notices…</p>
        ) : rows.length === 0 ? (
          <p className={`${ms.body} mt-3`}>No notices yet.</p>
        ) : (
          <ul className={`${ms.sheet} mt-4`}>
            {rows.map((n) => (
              <li key={n.id} className="border-b border-ms-line px-5 py-4 last:border-0">
                <p className={helpUi.h3}>{n.title}</p>
                <p className={ms.small}>
                  {NOTICE_STATE[n.state]} · updated {formatDayTime(n.updatedAt)}
                </p>
                <div className="mt-1 flex flex-wrap gap-x-5 text-[16px]">
                  <button type="button" className={`${helpUi.link} min-h-10`} aria-label={`Edit ${n.title}`} onClick={() => setForm({ id: n.id, title: n.title, message: n.message, state: n.state })}>
                    Edit
                  </button>
                  {confirming === n.id ? (
                    <>
                      <button type="button" disabled={busy} className="min-h-10 px-0 font-medium text-red-700 underline underline-offset-4 dark:text-red-300" onClick={() => void run(() => helpApi.removeNotice(n.id))}>
                        Delete for good
                      </button>
                      <button type="button" className={`${helpUi.link} min-h-10`} onClick={() => setConfirming('')}>
                        Keep it
                      </button>
                    </>
                  ) : (
                    <button type="button" className={`${helpUi.link} min-h-10`} aria-label={`Delete ${n.title}`} onClick={() => setConfirming(n.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const guideLink = (slug: string) => (
  <Link to={`/help/articles/${slug}`} className={helpUi.link}>
    {findGuide(slug)?.title ?? slug}
  </Link>
);

/** MySl8te staff only: which guides did not answer the question, most "No" answers first. */
export function GuideFeedback() {
  const [report, setReport] = useState<FeedbackReport | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    helpApi
      .feedbackReport()
      .then(setReport)
      .catch((err) => setError(helpError(err, 'We could not load the feedback.')));
  }, []);

  if (error) return <p className={helpUi.error}>{error}</p>;
  if (!report) return <p className={ms.body}>Loading feedback…</p>;
  if (report.totals.length === 0) return <p className={ms.body}>Nobody has rated a guide yet.</p>;
  return (
    <div className="grid gap-x-16 gap-y-10 lg:grid-cols-2">
      <div>
        <h2 className={`${helpUi.h2} mb-3`}>Did it answer the question?</h2>
        <table className="w-full text-left text-[16px]">
          <thead>
            <tr className="border-b border-ms-line text-ms-muted">
              <th className="py-2 pr-3 font-medium">Guide</th>
              <th className="w-16 py-2 text-right font-medium">No</th>
              <th className="w-16 py-2 text-right font-medium">Yes</th>
            </tr>
          </thead>
          <tbody>
            {report.totals.map((t) => (
              <tr key={t.slug} className="border-b border-ms-line">
                <td className="py-2.5 pr-3">{guideLink(t.slug)}</td>
                <td className="text-right tabular-nums">{t.no}</td>
                <td className="text-right tabular-nums">{t.yes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <h2 className={`${helpUi.h2} mb-3`}>What people wrote</h2>
        {report.comments.length === 0 ? (
          <p className={ms.body}>No notes yet.</p>
        ) : (
          <ul className="border-t border-ms-line">
            {report.comments.map((c) => (
              <li key={c.id} className="border-b border-ms-line py-3.5 text-[16px]">
                <p className="whitespace-pre-line break-words">{c.comment}</p>
                <p className={`${ms.small} mt-1`}>
                  {guideLink(c.slug)} · {formatDay(c.at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
