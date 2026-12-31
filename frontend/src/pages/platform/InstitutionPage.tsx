import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { formatDay, formatDayTime, helpError } from '../help/helpApi';
import { helpUi } from '../help/helpUi';
import {
  attention, PLANS, platformApi, PLATFORM_KEY, signInLink, timezones, TYPES, typeLabel, type Invite, type SchoolChange, type SchoolDetail, type StudentEmailMode,
} from './platformApi';
import { LoadState, PlatformShell } from './PlatformShell';

const CHANGES: Record<SchoolChange['action'], string> = {
  created: 'Created',
  suspended: 'Suspended',
  restored: 'Restored',
  admin_invited: 'Admin invited',
  deleted: 'Deleted',
  demo_dates: 'Demo dates set',
};

/** Runs a change, then reloads what the page shows. `note` is what to tell the person. */
function useSave() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (work: () => Promise<unknown>, done = 'Saved.') => {
    setBusy(true);
    setNote(null);
    try {
      await work();
      await queryClient.invalidateQueries({ queryKey: PLATFORM_KEY });
      setNote({ ok: true, text: done });
      return true;
    } catch (err) {
      setNote({ ok: false, text: helpError(err, 'We could not save this. Please try again.') });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, note, setNote, save };
}

const Note = ({ note }: { note: { ok: boolean; text: string } | null }) => (
  <p role={note && !note.ok ? 'alert' : 'status'} className={note ? (note.ok ? 'text-[16px] font-medium text-ms-ink' : helpUi.error) : 'sr-only'}>
    {note?.text}
  </p>
);

function Block({ id, title, text, children }: { id: string; title: string; text?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-x-12 gap-y-4 border-t border-ms-line py-8 lg:grid-cols-[260px_minmax(0,1fr)]">
      <div>
        <h2 id={id} className={helpUi.h2}>
          {title}
        </h2>
        {text && <p className="mt-1.5 text-[16px] leading-snug text-ms-muted">{text}</p>}
      </div>
      <div className="min-w-0 max-w-[720px]">{children}</div>
    </section>
  );
}

function CopyLink({ url, label }: { url: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <input readOnly aria-label={label} value={url} onFocus={(e) => e.target.select()} className={`${helpUi.field} !mt-0 min-w-0 !flex-[1_1_16rem]`} />
      <button
        type="button"
        className={ms.btnSecondary}
        onClick={() =>
          void navigator.clipboard?.writeText(url).then(
            () => setCopied(true),
            () => undefined
          )
        }
      >
        {copied ? 'Copied' : 'Copy link'}
      </button>
    </div>
  );
}

function InviteResult({ invite }: { invite: Invite }) {
  return (
    <div className="mb-6 rounded-lg bg-ms-sunk px-5 py-4 text-[16px]">
      <p className="font-semibold">{invite.emailed ? `We emailed an invitation to ${invite.email}.` : `We could not send an email to ${invite.email}. Send them this link yourself.`}</p>
      <p className="mb-3 mt-1 text-ms-muted">
        {invite.emailed && 'You can also send the link yourself. '}It works until {formatDay(invite.expiresAt)}. Anyone who has it can become this admin, so send it only to them.
      </p>
      <CopyLink url={invite.inviteUrl} label="Invitation link" />
    </div>
  );
}

function Details({ school }: { school: SchoolDetail }) {
  const { busy, note, setNote, save } = useSave();
  const [f, setF] = useState({ name: school.name, institutionMode: school.institutionMode as string, timezone: school.timezone });
  const set = (patch: Partial<typeof f>) => {
    setF({ ...f, ...patch });
    setNote(null);
  };
  const same = f.name.trim() === school.name && f.institutionMode === school.institutionMode && f.timezone === school.timezone;
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save(() => platformApi.update(school._id, { ...f, name: f.name.trim() }));
      }}
    >
      <div>
        <label htmlFor="name" className={ms.label}>
          Name
        </label>
        <input id="name" required maxLength={200} value={f.name} onChange={(e) => set({ name: e.target.value })} className={helpUi.field} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="type" className={ms.label}>
            Type
          </label>
          <select id="type" value={f.institutionMode} onChange={(e) => set({ institutionMode: e.target.value })} className={helpUi.field}>
            {TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="timezone" className={ms.label}>
            Time zone
          </label>
          <select id="timezone" value={f.timezone} onChange={(e) => set({ timezone: e.target.value })} className={helpUi.field}>
            {timezones(school.timezone).map((t) => (
              <option key={t} value={t}>
                {t.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>
      </div>
      {f.institutionMode !== school.institutionMode && <p className="text-[16px] font-medium text-amber-800 dark:text-amber-300">The type decides which Office pages they see. Check with them before changing it.</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={busy || same || !f.name.trim()} className={ms.btnPrimary}>
          {busy ? 'Saving…' : 'Save details'}
        </button>
        <Note note={note} />
      </div>
    </form>
  );
}

function Admins({ school, first }: { school: SchoolDetail; first: Invite | null }) {
  const { busy, note, setNote, save } = useSave();
  const [email, setEmail] = useState('');
  const [made, setMade] = useState<Invite | null>(first);
  const invite = (to: string) =>
    save(async () => {
      setMade(null);
      setMade(await platformApi.inviteAdmin(school._id, to));
      setEmail('');
    }, 'Invitation made.');
  return (
    <>
      {made && <InviteResult invite={made} />}
      {school.admins.length + school.invites.length > 0 ? (
        <ul className={`${ms.sheet} divide-y divide-ms-line`}>
          {school.admins.map((a) => (
            <li key={a.id} className="px-5 py-3.5 text-[16px]">
              <span className="block break-words font-semibold">{a.name}</span>
              <span className="block break-all text-[15px] text-ms-muted">{a.email}</span>
              <span className="block text-[15px] text-ms-muted">{a.suspended ? 'Login suspended' : a.lastSignIn ? `Last signed in ${formatDayTime(a.lastSignIn)}` : 'Has not signed in yet'}</span>
            </li>
          ))}
          {school.invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3.5 text-[16px]">
              <span className="min-w-0">
                <span className="block break-all font-semibold">{i.email}</span>
                <span className="block text-[15px] text-ms-muted">Invited, not joined yet. The link works until {formatDay(i.expiresAt)}.</span>
              </span>
              <span className="flex gap-5">
                <button type="button" disabled={busy} className={`${helpUi.link} min-h-10`} onClick={() => void invite(i.email)}>
                  Make a new link
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={`${helpUi.link} min-h-10`}
                  onClick={() => {
                    setMade(null);
                    void save(() => platformApi.removeInvite(school._id, i.id), 'Invitation removed. Its link no longer works.');
                  }}
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[16px] text-ms-muted">Nobody can run this school yet. Invite its first admin.</p>
      )}
      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          void invite(email.trim());
        }}
      >
        <label htmlFor="invite" className={ms.label}>
          Invite an admin
        </label>
        <div className="mt-1.5 flex flex-wrap gap-3">
          <input
            id="invite"
            type="email"
            required
            placeholder="name@example.edu"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setNote(null);
            }}
            className={`${helpUi.field} !mt-0 min-w-0 !flex-[1_1_16rem]`}
          />
          <button type="submit" disabled={busy || !email.trim()} className={ms.btnSecondary}>
            Invite
          </button>
        </div>
        <div className="mt-3">
          <Note note={note} />
        </div>
      </form>
    </>
  );
}

function Limits({ school }: { school: SchoolDetail }) {
  const { busy, note, setNote, save } = useSave();
  const [plan, setPlan] = useState(school.planCode);
  const [most, setMost] = useState(String(school.stats.maxPeople ?? ''));
  const number = Number(most);
  const valid = Number.isInteger(number) && number >= 1 && number <= 1_000_000;
  const same = plan === school.planCode && number === school.stats.maxPeople;
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save(() => platformApi.setLimits(school._id, { planCode: plan, maxSeats: number }));
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="plan" className={ms.label}>
            Plan
          </label>
          <select
            id="plan"
            value={plan}
            onChange={(e) => {
              setPlan(e.target.value);
              setMost(String(school.planLimits[e.target.value] ?? most));
              setNote(null);
            }}
            className={helpUi.field}
          >
            {PLANS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="most" className={ms.label}>
            Most people allowed
          </label>
          <input
            id="most"
            type="number"
            min={1}
            max={1_000_000}
            inputMode="numeric"
            value={most}
            onChange={(e) => {
              setMost(e.target.value);
              setNote(null);
            }}
            className={helpUi.field}
          />
        </div>
      </div>
      <p className="text-[16px] text-ms-muted">
        {school.stats.people.toLocaleString()} {school.stats.people === 1 ? 'person has' : 'people have'} a login now.
        {valid && number < school.stats.people && ' With this limit, nobody new can be added until some leave.'}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={busy || same || !valid} className={ms.btnPrimary}>
          {busy ? 'Saving…' : 'Save plan'}
        </button>
        <Note note={note} />
      </div>
    </form>
  );
}

function StudentLogins({ school }: { school: SchoolDetail }) {
  const { busy, note, setNote, save } = useSave();
  const saved = { mode: school.studentEmailMode ?? ('already-provided' as StudentEmailMode), domain: school.domain ?? '' };
  const [mode, setMode] = useState(saved.mode);
  const [domain, setDomain] = useState(saved.domain);
  const makes = mode === 'auto-generate';
  const radio = 'mt-1 h-[18px] w-[18px] shrink-0 accent-[rgb(var(--ms-accent))]';
  const choose = (next: StudentEmailMode) => {
    setMode(next);
    setNote(null);
  };
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save(() => platformApi.update(school._id, { studentEmailMode: mode, domain: domain.trim().toLowerCase() }));
      }}
    >
      <fieldset className="space-y-3 text-[16px]">
        <legend className="sr-only">How students get a login</legend>
        <label className="flex cursor-pointer gap-3">
          <input type="radio" name="student-email" className={radio} checked={!makes} onChange={() => choose('already-provided')} />
          <span>The school adds students with email addresses they already have</span>
        </label>
        <label className="flex cursor-pointer gap-3">
          <input type="radio" name="student-email" className={radio} checked={makes} onChange={() => choose('auto-generate')} />
          <span>Students on the school’s list set up their own login, and MySl8te gives them a school email address</span>
        </label>
      </fieldset>
      {makes && (
        <div>
          <label htmlFor="domain" className={ms.label}>
            Email addresses end with
          </label>
          <input
            id="domain"
            required
            placeholder="example.edu"
            value={domain}
            onChange={(e) => {
              setDomain(e.target.value);
              setNote(null);
            }}
            className={helpUi.field}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={busy || (mode === saved.mode && domain.trim() === saved.domain) || (makes && !domain.trim())} className={ms.btnPrimary}>
          {busy ? 'Saving…' : 'Save student logins'}
        </button>
        <Note note={note} />
      </div>
    </form>
  );
}

function Access({ school }: { school: SchoolDetail }) {
  const { busy, note, save } = useSave();
  const [asking, setAsking] = useState(false);
  if (school.holdsPlatformAdmins) return <p className="text-[16px] text-ms-muted">MySl8te’s own admins sign in through this one, so it cannot be suspended.</p>;
  const off = school.workflowState === 'suspended';
  const change = async () => {
    setAsking(false);
    await save(() => platformApi.update(school._id, { workflowState: off ? 'active' : 'suspended' }), off ? 'Restored. Everyone can sign in again.' : 'Suspended. Nobody there can use MySl8te now.');
  };
  return (
    <div className="space-y-4">
      {off ? (
        <>
          <p className="text-[16px]">Nobody at {school.name} can use MySl8te. Their data is kept.</p>
          <button type="button" disabled={busy} className={ms.btnPrimary} onClick={() => void change()}>
            {busy ? 'Restoring…' : 'Restore access'}
          </button>
        </>
      ) : asking ? (
        <div role="group" aria-labelledby="suspend-ask" className="rounded-lg bg-ms-sunk px-5 py-4">
          <p id="suspend-ask" className="text-[17px] font-semibold">
            Suspend {school.name}?
          </p>
          <p className="mt-1 text-[16px]">
            {school.stats.people === 1 ? 'The 1 person' : `All ${school.stats.people.toLocaleString()} people`} there will be stopped straight away, even if they are signed in. You can restore it at any time.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" autoFocus className={ms.btnSecondary} onClick={() => setAsking(false)}>
              Keep it active
            </button>
            <button type="button" disabled={busy} className={`${ms.btnPrimary} !bg-red-700 !text-white hover:!bg-red-800`} onClick={() => void change()}>
              Suspend
            </button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={busy} className={ms.btnSecondary} onClick={() => setAsking(true)}>
          {busy ? 'Suspending…' : 'Suspend access'}
        </button>
      )}
      <Note note={note} />
    </div>
  );
}

/** One school or college: who runs it, its settings, and whether it can be used. */
export function InstitutionPage() {
  const { id = '' } = useParams();
  const arrived = useLocation().state as { made?: boolean; invite?: Invite | null } | null;
  const { data: school, error, refetch } = useQuery({ queryKey: [...PLATFORM_KEY, 'school', id], queryFn: () => platformApi.school(id), staleTime: 0, retry: false });

  if (!school) {
    return (
      <PlatformShell title="Institution" back="/admin/institutions">
        <LoadState what="this institution" error={error ? helpError(error, 'We could not load this school.') : ''} retry={() => void refetch()} />
      </PlatformShell>
    );
  }
  const { stats } = school;
  const flag = attention(school);
  return (
    <PlatformShell title={school.name} back="/admin/institutions">
      <Link to="/admin/institutions" className={`${helpUi.link} hidden text-[16px] lg:inline`}>
        Institutions
      </Link>
      <h1 className={`${helpUi.h1} break-words lg:mt-3`}>{school.name}</h1>
      <p className={`${ms.body} mt-2`}>
        {school.code} · {typeLabel(school.institutionMode)} · Added {formatDay(school.createdAt)}
        {school.isDemo && ' · Demo, sends no email'}
        {flag && <span className="font-semibold text-amber-800 dark:text-amber-300"> · {flag}</span>}
      </p>
      {arrived?.made && (
        <p role="status" className="mt-6 text-[17px] font-semibold">
          {school.name} is ready. {arrived.invite ? 'Its admin joins with the invitation below.' : school.admins.length > 0 ? 'Give its admin the sign-in link below.' : 'Next, invite its first admin.'}
        </p>
      )}
      <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-5 pb-8 sm:grid-cols-4">
        {[
          ['Students', stats.students.toLocaleString()],
          ['Teachers', stats.teachers.toLocaleString()],
          ['Everyone', stats.people.toLocaleString()],
          ['Last sign-in', stats.lastSignIn ? formatDay(stats.lastSignIn) : 'Never'],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-[15px] text-ms-muted">{k}</dt>
            <dd className="mt-0.5 text-[21px] font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <Block id="sign-in" title="Sign-in link" text="Where their people sign in.">
        <CopyLink url={signInLink(school.code)} label="Sign-in link" />
        {school.hosts.length > 0 && !school.holdsPlatformAdmins && <p className="mt-3 break-words text-[16px] text-ms-muted">Also at {school.hosts.join(', ')}</p>}
      </Block>
      <Block id="admins" title="Admins" text="They set up the school and add everyone else.">
        <Admins school={school} first={arrived?.invite ?? null} />
      </Block>
      <Block id="requests" title="Help requests" text="Requests the school is still answering stay private to it.">
        <div className="space-y-1.5 text-[16px]">
          <p>
            {stats.ticketsWithUs > 0 ? (
              <Link to={`/help/desk?school=${school._id}`} className={helpUi.link}>
                {stats.ticketsWithUs} waiting for a reply from us
              </Link>
            ) : (
              'None are waiting for us.'
            )}
          </p>
          {stats.ticketsWithSchool > 0 && <p>{stats.ticketsWithSchool} waiting for a reply from the school</p>}
        </div>
      </Block>
      <Block id="details" title="Details">
        <Details school={school} />
      </Block>
      <Block id="limits" title="Plan" text="When the limit is reached, the school cannot add anyone new.">
        <Limits key={`${school.planCode}-${stats.maxPeople}`} school={school} />
      </Block>
      <Block id="logins" title="Student logins">
        <StudentLogins school={school} />
      </Block>
      <Block id="access" title="Access" text="Suspending stops everyone there. Nothing is deleted.">
        <Access school={school} />
      </Block>
      {school.changes.length > 0 && (
        <Block id="changes" title="Recent changes">
          <ul className="space-y-2 text-[16px]">
            {school.changes.map((c) => (
              <li key={c.id}>
                {CHANGES[c.action] ?? c.action}
                {c.detail.email && ` (${c.detail.email})`} <span className="text-ms-muted">by {c.by || 'a removed account'}, {formatDayTime(c.at)}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}
    </PlatformShell>
  );
}
