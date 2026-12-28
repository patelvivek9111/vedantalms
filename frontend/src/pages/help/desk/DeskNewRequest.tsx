import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import { ms } from '../../../styles/ms';
import { helpApi, helpError, IMPACTS, REQUEST_TOPICS, type DeskPerson, type Impact } from '../helpApi';
import { helpUi } from '../helpUi';
import { useTitle } from '../HelpLayout';

function PersonPicker({ person, onChange, error }: { person: DeskPerson | null; onChange: (p: DeskPerson | null) => void; error?: string }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ q: string; people: DeskPerson[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const typed = q.trim();

  useEffect(() => {
    if (typed.length < 2) return undefined;
    let gone = false;
    const timer = window.setTimeout(() => {
      helpApi
        .deskPeople(typed)
        .then((people) => {
          if (gone) return;
          setFound({ q: typed, people });
          setFailed(false);
        })
        .catch(() => !gone && setFailed(true));
    }, 250);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [typed]);

  if (person) {
    return (
      <div>
        <p className={ms.label}>Who needs help?</p>
        <div className="mt-1.5 flex items-center justify-between gap-4 rounded-md border border-ms-line px-4 py-3 text-[16px]">
          <span className="min-w-0">
            <span className="block font-semibold">{person.name}</span>
            <span className="block break-words text-[15px] text-ms-muted">
              {person.role} · {person.email}
            </span>
          </span>
          <button type="button" className={`${helpUi.link} min-h-10 shrink-0`} onClick={() => onChange(null)}>
            Change
          </button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <label htmlFor="person" className={ms.label}>
        Who needs help?
      </label>
      <input id="person" type="search" autoComplete="off" placeholder="Name or email" aria-invalid={Boolean(error)} aria-describedby="person-note" value={q} onChange={(e) => setQ(e.target.value)} className={helpUi.field} />
      <div id="person-note" aria-live="polite">
        {error && <p className={`${helpUi.error} mt-1.5`}>{error}</p>}
        {failed && <p className={`${helpUi.error} mt-1.5`}>We could not search. Please try again.</p>}
        {typed.length >= 2 && found?.q === typed && !failed && found.people.length === 0 && <p className={`${ms.small} mt-2`}>Nobody found. Try a last name or an email address.</p>}
      </div>
      {typed.length >= 2 && found && found.people.length > 0 && (
        <ul className={`${ms.sheet} mt-2`}>
          {found.people.map((p) => (
            <li key={p.id} className="border-b border-ms-line last:border-0">
              <button type="button" className="block w-full px-4 py-3 text-left text-[16px] transition-colors hover:bg-ms-sunk focus-visible:-outline-offset-2" onClick={() => onChange(p)}>
                <span className="block font-semibold">{p.name}</span>
                <span className="block break-words text-[15px] text-ms-muted">
                  {p.role} · {p.email}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** For phone calls and visits: staff write the request, and the person can follow it like any other. */
export function DeskNewRequest() {
  useTitle('Write down a request');
  const navigate = useNavigate();
  const platform = useAuth().user?.role === 'platform_admin';
  const [person, setPerson] = useState<DeskPerson | null>(null);
  const [form, setForm] = useState({ topic: '', impact: 'question' as Impact, subject: '', message: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const set = (patch: Partial<typeof form>) => {
    setForm({ ...form, ...patch });
    setErrors({});
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing: Record<string, string> = {
      ...(!person && { person: 'Choose the person who needs help.' }),
      ...(!form.topic && { topic: 'Choose what this is about.' }),
      ...(!form.subject.trim() && { subject: 'Write a short summary.' }),
      ...(!form.message.trim() && { message: 'Write what happened.' }),
    };
    setErrors(missing);
    const first = Object.keys(missing)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    setBusy(true);
    try {
      const made = await helpApi.deskCreate({ personId: person!.id, ...form });
      navigate(`/help/desk/${made.id}`, { replace: true });
    } catch (err) {
      setErrors({ form: helpError(err, 'We could not save this. Your text is still here, so please try again.') });
      setBusy(false);
    }
  };
  const problem = (key: string) =>
    errors[key] && (
      <p id={`${key}-error`} className={`${helpUi.error} mt-1.5`}>
        {errors[key]}
      </p>
    );

  return (
    <div className="max-w-[720px]">
      <Link to="/help/desk" className={`${helpUi.link} text-[16px]`}>
        Help desk
      </Link>
      <h1 className={`${helpUi.h1} mt-3`}>Write down a request</h1>
      <p className={`${ms.body} mt-2`}>
        For {platform ? 'a school admin who called you' : 'someone who called or came to the office'}. They can see it under Your requests, and you are set to answer it.
      </p>
      <form onSubmit={submit} noValidate className="mt-8 space-y-6">
        <PersonPicker
          person={person}
          error={errors.person}
          onChange={(p) => {
            setPerson(p);
            setErrors({});
          }}
        />
        <div>
          <label htmlFor="topic" className={ms.label}>
            What is it about?
          </label>
          <select id="topic" value={form.topic} aria-invalid={Boolean(errors.topic)} aria-describedby={errors.topic && 'topic-error'} onChange={(e) => set({ topic: e.target.value })} className={helpUi.field}>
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
          <label htmlFor="impact" className={ms.label}>
            How much does it affect them?
          </label>
          <select id="impact" value={form.impact} onChange={(e) => set({ impact: e.target.value as Impact })} className={helpUi.field}>
            {IMPACTS.map((i) => (
              <option key={i.id} value={i.id}>
                {i.theirs}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="subject" className={ms.label}>
            Short summary
          </label>
          <input id="subject" maxLength={160} value={form.subject} aria-invalid={Boolean(errors.subject)} aria-describedby={errors.subject && 'subject-error'} onChange={(e) => set({ subject: e.target.value })} className={helpUi.field} />
          {problem('subject')}
        </div>
        <div>
          <label htmlFor="message" className={ms.label}>
            What happened?
          </label>
          <p className={ms.small}>They can read this. Add private details later as an internal note.</p>
          <textarea id="message" rows={6} maxLength={5000} value={form.message} aria-invalid={Boolean(errors.message)} aria-describedby={errors.message && 'message-error'} onChange={(e) => set({ message: e.target.value })} className={helpUi.field} />
          {problem('message')}
        </div>
        {errors.form && (
          <p role="alert" className={helpUi.error}>
            {errors.form}
          </p>
        )}
        <button type="submit" disabled={busy} className={helpUi.btn}>
          {busy ? 'Saving…' : 'Save request'}
        </button>
      </form>
    </div>
  );
}
