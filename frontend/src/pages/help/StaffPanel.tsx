import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { DESK_STATUS, helpApi, helpError, IMPACTS, REQUEST_TOPICS, type RequestDetail, type RequestStatus } from './helpApi';
import { helpUi } from './helpUi';
import { WhoHasIt } from './WhoHasIt';

/** "Chrome 131 on Windows" from a browser string, with the raw text as the fallback. */
export function browserName(ua = ''): string {
  const browser = /Edg\/(\d+)/.exec(ua)
    ? `Edge ${RegExp.$1}`
    : /OPR\/(\d+)/.exec(ua)
      ? `Opera ${RegExp.$1}`
      : /SamsungBrowser\/(\d+)/.exec(ua)
        ? `Samsung Internet ${RegExp.$1}`
        : /(?:Chrome|CriOS)\/(\d+)/.exec(ua)
          ? `Chrome ${RegExp.$1}`
          : /(?:Firefox|FxiOS)\/(\d+)/.exec(ua)
            ? `Firefox ${RegExp.$1}`
            : /Version\/(\d+).*Safari/.exec(ua)
              ? `Safari ${RegExp.$1}`
              : '';
  const system = /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, system].filter(Boolean).join(' on ') || ua.slice(0, 80);
}

function PassOn({ request, onChange }: { request: RequestDetail; onChange: (r: RequestDetail) => void }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toPlatform = request.viewer === 'school';
  if (toPlatform ? request.level === 'platform' : !request.school) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return setError(toPlatform ? 'Say what you have tried.' : 'Say what the school should do next.');
    setBusy(true);
    setError('');
    try {
      if (toPlatform) {
        onChange(await helpApi.escalate(request.id, note.trim()));
        setOpen(false);
        setNote('');
      } else {
        await helpApi.sendBack(request.id, note.trim());
        navigate('/help/desk');
      }
    } catch (err) {
      setError(helpError(err, 'We could not pass this on. Please try again.'));
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  if (!open) {
    return (
      <button type="button" className={`${ms.btnSecondary} w-full`} onClick={() => setOpen(true)}>
        {toPlatform ? 'Send to MySl8te' : 'Send back to the school'}
      </button>
    );
  }
  return (
    <form onSubmit={submit}>
      <label htmlFor="pass-on" className={ms.label}>
        {toPlatform ? 'What have you tried?' : 'What should the school do next?'}
      </label>
      <p className={ms.small}>The person who asked does not see this note.</p>
      <textarea id="pass-on" autoFocus rows={4} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} className={helpUi.field} />
      {error && (
        <p role="alert" className={`${helpUi.error} mt-2`}>
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={helpUi.btn}>
          {busy ? 'Sending…' : toPlatform ? 'Send to MySl8te' : 'Send back'}
        </button>
        <button type="button" className={ms.btnSecondary} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Everything about a request except the conversation: who asked, whose turn it is, and what to change. */
export function StaffPanel({ request, onChange }: { request: RequestDetail; onChange: (r: RequestDetail) => void }) {
  const { requester, context, assignee } = request;
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let gone = false;
    helpApi.staff(request.id).then((s) => !gone && setStaff(s)).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [request.id]);

  const update = async (body: Parameters<typeof helpApi.update>[1]) => {
    setError('');
    try {
      onChange(await helpApi.update(request.id, body));
    } catch (err) {
      setError(helpError(err, 'We could not save that change. Please try again.'));
    }
  };

  const people = assignee && !staff.some((s) => s.id === assignee.id) ? [assignee, ...staff] : staff;
  const facts = [
    ['Affects', IMPACTS.find((i) => i.id === request.impact)?.label],
    ['Page', context?.page],
    ['Browser', context?.browser ? browserName(context.browser) : ''],
    ['Screen', context?.screen],
  ].filter((f): f is [string, string] => Boolean(f[1]));

  return (
    <aside aria-label="Request details" className="space-y-8">
      <WhoHasIt level={request.level} status={request.status} viaSchool={Boolean(request.school)} schoolName={request.school?.name} asker={requester?.name} />

      <div className="space-y-4">
        <div>
          <label htmlFor="status" className={ms.label}>
            Status
          </label>
          <select id="status" value={request.status} onChange={(e) => void update({ status: e.target.value as RequestStatus })} className={helpUi.field}>
            {(Object.keys(DESK_STATUS) as RequestStatus[]).map((s) => (
              <option key={s} value={s}>
                {DESK_STATUS[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="assignee" className={ms.label}>
            Answering
          </label>
          <select id="assignee" value={assignee?.id ?? ''} onChange={(e) => void update({ assigneeId: e.target.value || null })} className={helpUi.field}>
            <option value="">Nobody yet</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="topic" className={ms.label}>
            Topic
          </label>
          <select id="topic" value={request.topic} onChange={(e) => void update({ topic: e.target.value })} className={helpUi.field}>
            {REQUEST_TOPICS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <p role="alert" className={helpUi.error}>
            {error}
          </p>
        )}
      </div>

      {requester && (
        <div className="border-t border-ms-line pt-5 text-[16px]">
          <h2 className={helpUi.h3}>{requester.name}</h2>
          <p className="text-ms-muted">{[requester.role, request.school?.name].filter(Boolean).join(', ')}</p>
          {requester.email && (
            <p className="mt-1 break-words">
              <a className={helpUi.link} href={`mailto:${requester.email}`}>
                {requester.email}
              </a>
            </p>
          )}
          {!requester.signedIn && (
            <p className={`${ms.small} mt-2`}>Wrote without signing in, so we cannot be sure who this is. Check before you share anything about an account.</p>
          )}
        </div>
      )}

      {facts.length > 0 && (
        <dl className="space-y-2 border-t border-ms-line pt-5 text-[16px]">
          {facts.map(([name, value]) => (
            <div key={name} className="grid grid-cols-[5rem_1fr] gap-2">
              <dt className="text-ms-muted">{name}</dt>
              <dd className="min-w-0 break-words text-ms-ink">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <PassOn request={request} onChange={onChange} />
    </aside>
  );
}
