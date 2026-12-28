import React, { useEffect, useState } from 'react';
import { ms } from '../../../styles/ms';
import { formatDay, helpApi, helpError, PRIORITIES, REQUEST_TOPICS, type DeskConfig, type Priority } from '../helpApi';
import { helpUi } from '../helpUi';

/** Monday first on screen; the data starts on Sunday. */
const WEEK = [
  [1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday'], [0, 'Sunday'],
] as const;
const TIMES = [30, 60, 120, 240, 480, 960, 1440, 2400];
const timeLabel = (minutes: number) => (minutes < 60 ? `${minutes} minutes` : `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`);
const WHEN: Record<Priority, string> = {
  urgent: 'Several people have the problem',
  high: 'Someone cannot do their work',
  normal: 'A question',
  low: 'Set by you when it can wait',
};

/** Chrome still lists some places under their old names. */
const RENAMED: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Europe/Kiev': 'Europe/Kyiv',
};
const zoneName = (zone: string) => RENAMED[zone] ?? zone;
const browserZone = () => zoneName(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
function timezones(current: string): string[] {
  const all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  return [...new Set([current, browserZone(), 'UTC', ...all.map(zoneName)])].sort();
}

function Section({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-5 border-t border-ms-line py-8 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
      <legend className="sr-only">{title}</legend>
      <div>
        <h2 className={helpUi.h2} aria-hidden>
          {title}
        </h2>
        <p className={`${ms.small} mt-1.5 !text-[16px]`}>{text}</p>
      </div>
      <div className="min-w-0 space-y-5">{children}</div>
    </fieldset>
  );
}

function Check({ checked, onChange, label, hint }: { checked: boolean; onChange: (on: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-[16px]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[rgb(var(--ms-accent))]" />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-[15px] text-ms-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** Opening hours, reply times and who answers what. Admins change them; office staff can read them. */
export function DeskSettings({ platform }: { platform: boolean }) {
  const [form, setForm] = useState<DeskConfig | null>(null);
  const [holiday, setHoliday] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    helpApi
      .deskConfig()
      // Until a desk saves its settings, the admin's own time zone is the best guess.
      .then((c) => setForm(c.saved || c.timezone !== 'UTC' ? c : { ...c, timezone: browserZone() }))
      .catch((err) => setMessage({ ok: false, text: helpError(err, 'We could not load the settings.') }));
  }, []);

  if (!form) return <p className={message ? helpUi.error : ms.body}>{message?.text ?? 'Loading settings…'}</p>;

  const set = (patch: Partial<DeskConfig>) => {
    setForm({ ...form, ...patch });
    setMessage(null);
  };
  const setDay = (d: number, patch: Partial<DeskConfig['days'][number]>) => set({ days: form.days.map((x, i) => (i === d ? { ...x, ...patch } : x)) });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setForm(await helpApi.saveDeskConfig(form));
      setMessage({ ok: true, text: 'Saved. New requests and replies follow these rules from now on.' });
    } catch (err) {
      setMessage({ ok: false, text: helpError(err, 'We could not save the settings. Please try again.') });
    } finally {
      setBusy(false);
    }
  };
  const timeInput = `${helpUi.field} !mt-0 min-w-0 !w-40 !px-2.5 tabular-nums`;

  return (
    <form onSubmit={save} noValidate className="max-w-[920px]">
      <p className={`${ms.body} mb-6`}>
        {form.canEdit ? 'These rules decide when a reply is due and who gets each request.' : 'A school admin can change these settings.'}
      </p>
      <fieldset disabled={!form.canEdit} className="min-w-0">
        <Section title="Opening hours" text="Reply times count only while the desk is open.">
          <div>
            <label htmlFor="timezone" className={ms.label}>
              Time zone
            </label>
            <select id="timezone" value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} className={helpUi.field}>
              {timezones(form.timezone).map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>
          <Check checked={form.allDay} onChange={(allDay) => set({ allDay })} label="Open day and night, every day" />
          {!form.allDay && (
            <ul className="divide-y divide-ms-line border-y border-ms-line">
              {WEEK.map(([d, name]) => (
                <li key={d} className="flex min-h-[62px] flex-wrap items-center gap-x-4 gap-y-2 py-2 text-[16px]">
                  <label className="flex w-36 cursor-pointer items-center gap-3">
                    <input type="checkbox" checked={form.days[d].open} onChange={(e) => setDay(d, { open: e.target.checked })} className="h-[18px] w-[18px] accent-[rgb(var(--ms-accent))]" />
                    {name}
                  </label>
                  {form.days[d].open ? (
                    <span className="flex min-w-0 items-center gap-2">
                      <input type="time" aria-label={`${name}, opens`} value={form.days[d].from} onChange={(e) => setDay(d, { from: e.target.value })} className={timeInput} />
                      to
                      <input type="time" aria-label={`${name}, closes`} value={form.days[d].to} onChange={(e) => setDay(d, { to: e.target.value })} className={timeInput} />
                    </span>
                  ) : (
                    <span className="text-ms-muted">Closed</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!form.allDay && (
            <div>
              <label htmlFor="holiday" className={ms.label}>
                Days off, such as holidays
              </label>
              <div className="mt-1.5 flex gap-2">
                <input id="holiday" type="date" value={holiday} onChange={(e) => setHoliday(e.target.value)} className={`${helpUi.field} !mt-0 !w-48`} />
                <button
                  type="button"
                  disabled={!holiday}
                  className={`${ms.btnSecondary} disabled:opacity-60`}
                  onClick={() => {
                    set({ holidays: [...new Set([...form.holidays, holiday])].sort() });
                    setHoliday('');
                  }}
                >
                  Add day
                </button>
              </div>
              {form.holidays.length > 0 && (
                <ul className="mt-3 text-[16px]">
                  {form.holidays.map((h) => (
                    <li key={h} className="flex items-center gap-5">
                      <span className="w-32 tabular-nums">{formatDay(`${h}T12:00:00`)}</span>
                      <button type="button" className={`${helpUi.link} min-h-9`} aria-label={`Remove ${formatDay(`${h}T12:00:00`)}`} onClick={() => set({ holidays: form.holidays.filter((x) => x !== h) })}>
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Section>

        <Section title="Reply times" text={`How long someone should wait for each reply, in open hours.${platform ? '' : ' A request that is late for 2 of your open days goes to MySl8te.'}`}>
          <ul className="divide-y divide-ms-line border-y border-ms-line">
            {PRIORITIES.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 py-3 text-[16px]">
                <label htmlFor={`target-${p.id}`}>
                  <span className="block font-medium">{p.label}</span>
                  <span className="text-[15px] text-ms-muted">{WHEN[p.id]}</span>
                </label>
                <select id={`target-${p.id}`} value={form.targets[p.id]} onChange={(e) => set({ targets: { ...form.targets, [p.id]: Number(e.target.value) } })} className={`${helpUi.field} !mt-0 !w-36 shrink-0`}>
                  {[...new Set([...TIMES, form.targets[p.id]])].sort((a, b) => a - b).map((m) => (
                    <option key={m} value={m}>
                      {timeLabel(m)}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          <Check checked={form.lateReminders} onChange={(lateReminders) => set({ lateReminders })} label="Remind us when a reply is late" hint="Goes to the email address you add under Email and closing." />
          <Check checked={form.showTarget} onChange={(showTarget) => set({ showTarget })} label="Tell people when to expect a reply" hint="Shows the time on their request until you answer." />
        </Section>

        <Section title="Who answers" text="New requests go to the person you choose for the topic.">
          <div className="grid gap-4 sm:grid-cols-2">
            {REQUEST_TOPICS.map((t) => (
              <div key={t.id}>
                <label htmlFor={`owner-${t.id}`} className={ms.label}>
                  {t.label}
                </label>
                <select
                  id={`owner-${t.id}`}
                  value={form.topicOwners.find((o) => o.topic === t.id)?.userId ?? ''}
                  onChange={(e) => set({ topicOwners: [...form.topicOwners.filter((o) => o.topic !== t.id), ...(e.target.value ? [{ topic: t.id, userId: e.target.value }] : [])] })}
                  className={helpUi.field}
                >
                  <option value="">{form.shareEvenly ? 'Shared' : 'Anyone'}</option>
                  {form.staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <Check checked={form.shareEvenly} onChange={(shareEvenly) => set({ shareEvenly })} label="Share the other requests evenly" hint="Each one goes to the person with the fewest waiting for a reply." />
        </Section>

        <Section title="Email and closing" text="The Help menu shows how many requests are waiting. Add an address to get an email too.">
          <div>
            <label htmlFor="alert-email" className={ms.label}>
              Send new requests and replies to this email address <span className="font-normal text-ms-muted">(optional)</span>
            </label>
            <input id="alert-email" type="email" maxLength={254} placeholder="office@school.edu" value={form.alertEmail} onChange={(e) => set({ alertEmail: e.target.value })} className={helpUi.field} />
            <p className={`${ms.small} mt-1.5`}>The email has the request number and a link. It never quotes what was written.</p>
          </div>
          <div>
            <label htmlFor="auto-solve" className={ms.label}>
              Close an answered request when nobody writes back
            </label>
            <select id="auto-solve" value={form.autoSolveDays} onChange={(e) => set({ autoSolveDays: Number(e.target.value) })} className={helpUi.field}>
              {[...new Set([0, 3, 7, 14, 30, form.autoSolveDays])].sort((a, b) => a - b).map((d) => (
                <option key={d} value={d}>
                  {d === 0 ? 'Never' : `After ${d} days`}
                </option>
              ))}
            </select>
            <p className={`${ms.small} mt-1.5`}>The person is told, and a reply opens it again.</p>
          </div>
        </Section>
      </fieldset>
      {form.canEdit && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-ms-line pt-6">
          <button type="submit" disabled={busy} className={helpUi.btn}>
            {busy ? 'Saving…' : 'Save settings'}
          </button>
          <p aria-live="polite" className={message?.ok ? 'text-[16px] font-medium text-emerald-700 dark:text-emerald-300' : helpUi.error}>
            {message?.text}
          </p>
        </div>
      )}
    </form>
  );
}
