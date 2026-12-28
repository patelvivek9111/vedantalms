import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { getInstitutionByCode, searchInstitutions, type PublicInstitution } from '../../services/institutionDirectory';
import { getStoredInstitutionCode } from '../../utils/institutionSession';
import { ms } from '../../styles/ms';
import { audienceForRole } from './guides';
import { pageBeforeHelp } from './cameFrom';
import { FilePicker } from './FilePicker';
import { searchGuides } from './guideSearch';
import { helpApi, helpError, IMPACTS, REQUEST_TOPICS, type Impact, type RequestForm, type RequestLevel, type SupportSettings } from './helpApi';
import { helpUi } from './helpUi';
import { useTitle } from './HelpLayout';
import { SchoolContact } from './SchoolContact';
import { WhoHasIt } from './WhoHasIt';

type Field = 'topic' | 'subject' | 'message' | 'name' | 'email';
type Sent = { number: number; level: RequestLevel; school: string | null; to: string; guestLink?: string; email?: string; replyBy?: string | null };

const DRAFT = 'help:draft';

function SchoolPicker({ school, onChange }: { school: PublicInstitution | null; onChange: (s: PublicInstitution | null) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PublicInstitution[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const text = q.trim();
    setFailed(false);
    if (text.length < 2) {
      setFound(null);
      return undefined;
    }
    let gone = false;
    const timer = window.setTimeout(() => {
      searchInstitutions(text)
        .then((rows) => !gone && setFound(rows))
        .catch(() => !gone && setFailed(true));
    }, 280);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [q]);

  if (school) {
    return (
      <div>
        <p className={ms.label}>School or college</p>
        <p className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-ms-line px-3.5 py-1.5 text-[16px]">
          {school.brand?.displayName || school.name}
          <button type="button" className={`${helpUi.link} min-h-8`} onClick={() => onChange(null)}>
            Change school
          </button>
        </p>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor="school" className={ms.label}>
        School or college <span className="font-normal text-ms-muted">(optional)</span>
      </label>
      <input id="school" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or code" autoComplete="off" className={helpUi.field} />
      <div aria-live="polite">
        {failed && <p className={`${helpUi.error} mt-2`}>We could not search schools. You can leave this empty and name your school in the message.</p>}
        {found?.length === 0 && <p className={`${ms.small} mt-2`}>No schools matched. You can leave this empty and name your school in the message.</p>}
        {found && found.length > 0 && (
          <ul className="mt-2 rounded-md border border-ms-line">
            {found.slice(0, 6).map((s) => (
              <li key={s.code} className="border-b border-ms-line last:border-0">
                <button
                  type="button"
                  className="w-full px-3.5 py-2.5 text-left text-[16px] hover:bg-ms-sunk focus-visible:-outline-offset-2"
                  onClick={() => {
                    onChange(s);
                    setQ('');
                  }}
                >
                  {s.brand?.displayName || s.name} <span className="text-ms-muted">{s.code}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function SentPanel({ sent, onAgain }: { sent: Sent; onAgain: () => void }) {
  const [copied, setCopied] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const viaSchool = sent.level === 'school';
  return (
    <div className="max-w-[720px]">
      <h1 ref={heading} tabIndex={-1} className={`${helpUi.h1} outline-none`}>
        We have your request
      </h1>
      <p className={`${ms.lead} mt-3`}>
        Your request number is <strong className="font-semibold tabular-nums text-ms-ink">{sent.number}</strong>.
      </p>
      <div className={`${ms.sheet} mt-7 p-5 sm:p-7`}>
        <WhoHasIt level={sent.level} status="open" viaSchool={viaSchool} schoolName={sent.school} replyBy={sent.replyBy} justSent />
      </div>
      {sent.guestLink && (
        <div className="mt-8">
          <h2 className={helpUi.h2}>Keep this private link</h2>
          <p className={`${ms.body} mt-1.5`}>
            It opens your request and the replies. Anyone who has it can read them. We also try to email it to {sent.email}.
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input readOnly aria-label="Private link to your request" value={sent.guestLink} onFocus={(e) => e.target.select()} className={`${ms.input} !mt-0 min-w-0 flex-1`} />
            <button
              type="button"
              className={ms.btnSecondary}
              onClick={() => {
                navigator.clipboard
                  ?.writeText(sent.guestLink!)
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
              }}
            >
              {copied ? 'Link copied' : 'Copy link'}
            </button>
          </div>
        </div>
      )}
      <div className="mt-8 flex flex-wrap gap-3">
        <Link to={sent.to} className={helpUi.btn}>
          Open your request
        </Link>
        <button type="button" className={helpUi.btnQuiet} onClick={onAgain}>
          Send another request
        </button>
      </div>
    </div>
  );
}

type Draft = { topic: string; impact: Impact; subject: string; message: string };
const EMPTY: Draft = { topic: '', impact: 'question', subject: '', message: '' };

function savedDraft(): Draft {
  try {
    return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(DRAFT) || '{}') };
  } catch {
    return EMPTY;
  }
}

export function HelpContact() {
  useTitle('Contact support');
  const { user } = useAuth();
  const location = useLocation();
  const [draft, setDraft] = useState<Draft>(() => {
    const saved = savedDraft();
    const subject = (location.state as { subject?: string } | null)?.subject;
    return subject && !saved.subject ? { ...saved, subject } : saved;
  });
  const [person, setPerson] = useState({ name: '', email: '', website: '' });
  const [school, setSchool] = useState<PublicInstitution | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [settings, setSettings] = useState<SupportSettings | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);

  const userId = user?._id;
  useEffect(() => {
    let gone = false;
    if (userId) {
      helpApi.settings().then((s) => !gone && setSettings(s)).catch(() => undefined);
    } else {
      const code = getStoredInstitutionCode();
      if (code) void getInstitutionByCode(code).then((s) => !gone && s && setSchool(s));
    }
    return () => {
      gone = true;
    };
  }, [userId]);

  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify(draft));
    } catch {
      /* storage is off, so the draft lives only on this page */
    }
  }, [draft]);

  const suggestions = useMemo(
    () => (draft.subject.trim().length >= 4 ? searchGuides(draft.subject, audienceForRole(user?.role), 3) : []),
    [draft.subject, user?.role]
  );
  const page = pageBeforeHelp();

  const change = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !(key in patch))));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const found: Partial<Record<Field, string>> = {};
    if (!user && !person.name.trim()) found.name = 'Enter your name.';
    if (!user && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email.trim())) found.email = 'Enter an email address like name@example.com.';
    if (!draft.topic) found.topic = 'Choose what this is about.';
    if (!draft.subject.trim()) found.subject = 'Write a short summary.';
    if (!draft.message.trim()) found.message = 'Tell us what happened.';
    setErrors(found);
    setFailure('');
    const first = (['name', 'email', 'topic', 'subject', 'message'] as Field[]).find((f) => found[f]);
    if (first) {
      document.getElementById(`contact-${first}`)?.focus();
      return;
    }
    const form: RequestForm = {
      ...draft,
      page: user ? page : '',
      browser: navigator.userAgent.slice(0, 300),
      screen: `${window.innerWidth} x ${window.innerHeight}`,
    };
    setBusy(true);
    try {
      if (user) {
        const made = await helpApi.create(form, files);
        setSent({ number: made.number, level: made.level, school: made.school?.name ?? null, to: `/help/requests/${made.id}`, replyBy: made.replyBy });
      } else {
        const made = await helpApi.createGuest({ ...form, ...person, name: person.name.trim(), email: person.email.trim(), schoolCode: school?.code });
        const to = `/help/track#${made.token}`;
        setSent({ number: made.number, level: made.level, school: made.school, to, guestLink: `${window.location.origin}${to}`, email: person.email.trim() });
      }
      setDraft(EMPTY);
      setFiles([]);
      window.scrollTo(0, 0);
    } catch (err) {
      setFailure(helpError(err, 'We could not send your request. Your text is still here, so please try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (sent) return <SentPanel sent={sent} onAgain={() => setSent(null)} />;

  const describe = (field: Field) => (errors[field] ? { 'aria-invalid': true, 'aria-describedby': `contact-${field}-error` } : {});
  const problem = (field: Field) =>
    errors[field] && (
      <p id={`contact-${field}-error`} className={`${helpUi.error} mt-1.5`}>
        {errors[field]}
      </p>
    );
  const toSchool = user ? settings?.goesTo === 'school' : Boolean(school);

  return (
    <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,720px)_minmax(240px,300px)] lg:justify-between">
      <div>
        <h1 className={helpUi.h1}>Contact support</h1>
        <p className={`${ms.lead} mt-3`}>Tell us what happened. You can follow the reply here.</p>

        <form noValidate onSubmit={submit} className={`${ms.sheet} mt-7`}>
          {!user && (
            <div className={`${helpUi.fieldset} grid gap-5 sm:grid-cols-2`}>
              <div>
                <label htmlFor="contact-name" className={ms.label}>
                  Your name
                </label>
                <input id="contact-name" autoComplete="name" maxLength={120} value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} className={helpUi.field} {...describe('name')} />
                {problem('name')}
              </div>
              <div>
                <label htmlFor="contact-email" className={ms.label}>
                  Email address you can open
                </label>
                <input id="contact-email" type="email" autoComplete="email" maxLength={254} value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} className={helpUi.field} {...describe('email')} />
                {problem('email')}
              </div>
              <div className="sm:col-span-2">
                <SchoolPicker school={school} onChange={setSchool} />
              </div>
              {/* People never see this. Programs that fill in every field do. */}
              <div className="absolute -left-[9999px]" aria-hidden>
                <label>
                  Leave this empty
                  <input tabIndex={-1} autoComplete="off" value={person.website} onChange={(e) => setPerson({ ...person, website: e.target.value })} />
                </label>
              </div>
            </div>
          )}

          <div className={`${helpUi.fieldset} space-y-6`}>
            <div>
              <label htmlFor="contact-topic" className={ms.label}>
                What is it about?
              </label>
              <select id="contact-topic" value={draft.topic} onChange={(e) => change({ topic: e.target.value })} className={helpUi.field} {...describe('topic')}>
                <option value="">Choose a topic</option>
                {REQUEST_TOPICS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              {problem('topic')}
            </div>

            <div>
              <label htmlFor="contact-subject" className={ms.label}>
                Short summary
              </label>
              <input id="contact-subject" maxLength={160} value={draft.subject} onChange={(e) => change({ subject: e.target.value })} placeholder="For example: I cannot open my maths assignment" className={helpUi.field} {...describe('subject')} />
              {problem('subject')}
              <div aria-live="polite">
                {suggestions.length > 0 && (
                  <div className="mt-3 rounded-md bg-ms-sunk px-4 py-3">
                    <p className="text-[16px] font-medium text-ms-ink">These guides may answer it now</p>
                    <ul className="mt-1">
                      {suggestions.map((g) => (
                        <li key={g.slug}>
                          <Link to={`/help/articles/${g.slug}`} className={`${helpUi.link} block py-1.5 text-[16px]`}>
                            {g.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="contact-message" className={ms.label}>
                What happened?
              </label>
              <p id="contact-message-hint" className={`${ms.small} mt-0.5`}>
                Say what you were doing, what you expected, and what you saw instead. Do not include your password.
              </p>
              <textarea id="contact-message" rows={7} maxLength={5000} value={draft.message} onChange={(e) => change({ message: e.target.value })} className={helpUi.field} {...describe('message')} />
              {problem('message')}
            </div>

            <fieldset>
              <legend className={ms.label}>How much does it affect you?</legend>
              <div className="mt-1.5 space-y-1">
                {IMPACTS.map((i) => (
                  <label key={i.id} className="flex min-h-10 cursor-pointer items-center gap-3 text-[16px] text-ms-ink">
                    <input type="radio" name="impact" checked={draft.impact === i.id} onChange={() => change({ impact: i.id })} className="h-4 w-4 accent-[rgb(var(--ms-accent))]" />
                    {i.label}
                  </label>
                ))}
              </div>
            </fieldset>

            {user && <FilePicker files={files} onChange={setFiles} label="Screenshots or files" />}
          </div>

          <div className={`${helpUi.fieldset} bg-ms-page`}>
            <p className={ms.small}>
              {user && page ? `We add the page you came from (${page}), your browser and your screen size.` : 'We add your browser and screen size.'} It helps us find the
              problem.
            </p>
            {failure && (
              <p role="alert" className={`${helpUi.error} mt-3`}>
                {failure}
              </p>
            )}
            <button type="submit" disabled={busy} className={`${helpUi.btn} mt-4`}>
              {busy ? 'Sending…' : 'Send request'}
            </button>
          </div>
        </form>
      </div>

      <aside className="space-y-10 lg:pt-2">
        <div>
          <h2 className={helpUi.h2}>Who will read it</h2>
          <p className={`${ms.body} mt-1.5`}>
            {toSchool
              ? `${(user ? settings?.schoolName : school?.brand?.displayName || school?.name) || 'Your school'} reads it first. The office can fix most things about accounts, classes and fees, and can pass it on to MySl8te. If nobody there answers in time, MySl8te gets it.`
              : user && !settings
                ? 'Your school or MySl8te, depending on your role.'
                : 'MySl8te support.'}
          </p>
        </div>
        <SchoolContact settings={settings} />
        <div>
          <h2 className={helpUi.h2}>Not for emergencies</h2>
          <p className={`${ms.body} mt-1.5`}>Requests are not watched all the time. If someone is in danger, call your school or the emergency services.</p>
        </div>
      </aside>
    </div>
  );
}
