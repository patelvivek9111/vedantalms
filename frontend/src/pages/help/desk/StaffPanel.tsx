import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { ms } from '../../../styles/ms';
import { DESK_STATUS, helpApi, helpError, IMPACTS, PRIORITIES, REQUEST_TOPICS, type DeskChange, type Priority, type RequestDetail, type RequestStatus } from '../helpApi';
import { helpUi } from '../helpUi';
import { DueTime } from './DeskMarks';
import { WhoHasIt } from '../WhoHasIt';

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

function TagEditor({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => Promise<void> }) {
  const [text, setText] = useState('');
  const [known, setKnown] = useState<string[]>([]);
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const tag = text.trim().toLowerCase();
    if (tag && !tags.includes(tag)) void onChange([...tags, tag]);
    setText('');
  };
  return (
    <form onSubmit={add}>
      <label htmlFor="tag" className={ms.label}>
        Tags
      </label>
      {tags.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-2">
          {tags.map((t) => (
            <li key={t} className="flex max-w-full items-center rounded-md bg-ms-sunk pl-3 text-[15px]">
              <span className="min-w-0 break-words py-1">{t}</span>
              <button type="button" aria-label={`Remove the tag ${t}`} className="flex h-9 w-9 shrink-0 items-center justify-center p-0 text-ms-muted hover:text-ms-ink" onClick={() => void onChange(tags.filter((x) => x !== t))}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1.5 flex gap-2">
        <input
          id="tag"
          list="known-tags"
          maxLength={30}
          autoComplete="off"
          placeholder="Add a tag"
          value={text}
          onFocus={() => {
            if (known.length === 0) helpApi.deskChoices().then((c) => setKnown(c.tags)).catch(() => undefined);
          }}
          onChange={(e) => setText(e.target.value)}
          className={`${helpUi.field} !mt-0 min-w-0`}
        />
        <datalist id="known-tags">
          {known.filter((t) => !tags.includes(t)).map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        {text.trim() && (
          <button type="submit" className={`${ms.btnSecondary} !px-4`}>
            Add
          </button>
        )}
      </div>
    </form>
  );
}

/** What else this person has asked, and a way to join a request that says the same thing twice. */
function OtherRequests({ request }: { request: RequestDetail }) {
  const navigate = useNavigate();
  const [joining, setJoining] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { others } = request;
  if (!others || others.total === 0) return null;
  const join = async (id: string) => {
    setBusy(true);
    setError('');
    try {
      const into = await helpApi.merge(request.id, id);
      navigate(`/help/desk/${into.id}`);
    } catch (err) {
      setError(helpError(err, 'We could not join these requests. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="border-t border-ms-line pt-5 text-[16px]">
      <h2 className={helpUi.h3}>
        {others.total === 1 ? '1 other request' : `${others.total} other requests`} from {request.requester?.name}
      </h2>
      <ul className="mt-1">
        {others.recent.map((o) => (
          <li key={o.id} className="border-b border-ms-line py-3 last:border-0">
            <Link to={`/help/desk/${o.id}`} className={`${helpUi.link} break-words`}>
              {o.subject}
            </Link>
            <p className={ms.small}>
              {o.number} · {DESK_STATUS[o.status]}
            </p>
            {o.canMerge && !request.mergedInto && (
              joining === o.id ? (
                <div className="mt-2">
                  <p className="text-[15px]">This moves every message here into request {o.number} and closes this one. It cannot be undone.</p>
                  <div className="mt-1 flex gap-5">
                    <button type="button" disabled={busy} className={`${helpUi.link} min-h-10`} onClick={() => void join(o.id)}>
                      {busy ? 'Joining…' : 'Join them'}
                    </button>
                    <button type="button" className={`${helpUi.link} min-h-10`} onClick={() => setJoining('')}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className={`${helpUi.link} min-h-9 text-[15px]`} aria-label={`Join with this one, request ${o.number}`} onClick={() => setJoining(o.id)}>
                  Join with this one
                </button>
              )
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className={`${helpUi.error} mt-2`}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Everything about a request except the conversation: who asked, whose turn it is, and what to change. */
export function StaffPanel({ request, onChange }: { request: RequestDetail; onChange: (r: RequestDetail) => void }) {
  const { requester, context, assignee } = request;
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState('');
  const me = useAuth().user?._id;

  useEffect(() => {
    let gone = false;
    helpApi.staff(request.id).then((s) => !gone && setStaff(s)).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [request.id]);

  const update = async (body: DeskChange) => {
    setError('');
    try {
      onChange(await helpApi.update(request.id, body));
    } catch (err) {
      setError(helpError(err, 'We could not save that change. Please try again.'));
    }
  };

  const people = assignee && !staff.some((s) => s.id === assignee.id) ? [assignee, ...staff] : staff;
  const facts = [
    ['Affects', IMPACTS.find((i) => i.id === request.impact)?.theirs],
    ['Page', context?.page],
    ['Browser', context?.browser ? browserName(context.browser) : ''],
    ['Screen', context?.screen],
  ].filter((f): f is [string, string] => Boolean(f[1]));

  return (
    <aside aria-label="Request details" className="space-y-8">
      <WhoHasIt level={request.level} status={request.status} viaSchool={Boolean(request.school)} schoolName={request.school?.name} asker={requester?.name} />

      <div className="space-y-4">
        {request.dueAt && (
          <p className="text-[16px]">
            <DueTime at={request.dueAt} />
          </p>
        )}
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
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor="assignee" className={ms.label}>
              Answering
            </label>
            {me && assignee?.id !== me && staff.some((s) => s.id === me) && (
              <button type="button" className={`${helpUi.link} text-[15px]`} onClick={() => void update({ assigneeId: me })}>
                Give to me
              </button>
            )}
          </div>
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
          <label htmlFor="priority" className={ms.label}>
            Priority
          </label>
          <select id="priority" value={request.priority} onChange={(e) => void update({ priority: e.target.value as Priority })} className={helpUi.field}>
            {PRIORITIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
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
        <TagEditor tags={request.tags ?? []} onChange={(tags) => update({ tags })} />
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
          {request.loggedBy && <p className={`${ms.small} mt-2`}>Written down by {request.loggedBy}.</p>}
          {!requester.signedIn && (
            <p className={`${ms.small} mt-2`}>Wrote without signing in, so we cannot be sure who this is. Check before you share anything about an account.</p>
          )}
        </div>
      )}

      <OtherRequests request={request} />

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

      {!request.mergedInto && <PassOn request={request} onChange={onChange} />}
    </aside>
  );
}
