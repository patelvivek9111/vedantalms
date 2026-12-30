import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { DueTime, PriorityMark } from '../help/desk/DeskMarks';
import { rememberList } from '../help/desk/deskTrail';
import { ARRIVED, formatDay, helpError, topicLabel, type DeskRow } from '../help/helpApi';
import { helpUi } from '../help/helpUi';
import { attention, platformApi, PLATFORM_KEY, type Enquiry } from './platformApi';
import { LoadState, PlatformShell } from './PlatformShell';
import { SchoolList } from './SchoolList';

const SHOWN = 8;
const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function Section({ id, title, total, link, children }: { id: string; title: string; total?: number; link?: { to: string; label: string }; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-12">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id={id} className={helpUi.h2}>
          {title}
          {total ? <span className="ml-2 font-normal tabular-nums text-ms-muted">{total.toLocaleString()}</span> : null}
        </h2>
        {link && (
          <Link to={link.to} className={`${helpUi.link} text-[16px]`}>
            {link.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Tickets({ rows, view }: { rows: DeskRow[]; view: string }) {
  return (
    <ul className={`${ms.sheet} divide-y divide-ms-line`}>
      {rows.map((r) => (
        <li key={r.id}>
          <Link
            to={`/help/desk/${r.id}`}
            onClick={() => rememberList({ search: `view=${view}`, ids: rows.map((x) => x.id) })}
            className="grid gap-x-6 gap-y-1.5 px-5 py-3.5 text-[16px] leading-snug transition-colors hover:bg-ms-sunk focus-visible:-outline-offset-2 lg:grid-cols-[minmax(0,1fr)_7rem_10rem]"
          >
            <span className="min-w-0">
              <span className="block break-words font-semibold">{r.subject}</span>
              <span className="mt-0.5 block break-words text-[15px] text-ms-muted">
                {[r.school ?? 'No school', r.from, topicLabel(r.topic)].join(' · ')}
              </span>
              {r.escalatedBy && <span className="mt-0.5 block text-[15px] text-ms-muted">{ARRIVED[r.escalatedBy]}</span>}
            </span>
            <span className="contents max-lg:flex max-lg:flex-wrap max-lg:gap-x-5 max-lg:text-[15px]">
              <PriorityMark priority={r.priority} />
              <DueTime at={r.dueAt} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function EnquiryRow({ enquiry }: { enquiry: Enquiry }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const move = async (status: Enquiry['status']) => {
    setBusy(true);
    setError('');
    try {
      await platformApi.updateEnquiry(enquiry.id, status);
      await queryClient.invalidateQueries({ queryKey: PLATFORM_KEY });
    } catch (err) {
      setError(helpError(err, 'We could not save this. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 px-5 py-4 text-[16px]">
      <div className="min-w-0 flex-[1_1_20rem]">
        <p className="break-words font-semibold">{enquiry.organization}</p>
        <p className="mt-0.5 break-words text-[15px] text-ms-muted">
          {enquiry.name}, {enquiry.jobTitle} · {enquiry.userCount} people · {formatDay(enquiry.createdAt)}
          {enquiry.status === 'contacted' && ' · Contacted'}
        </p>
        <a href={`mailto:${enquiry.email}`} className={`${helpUi.link} break-all text-[15px]`}>
          {enquiry.email}
        </a>
        {enquiry.extra && <p className="mt-2 max-w-[68ch] whitespace-pre-line break-words">{enquiry.extra}</p>}
        {error && (
          <p role="alert" className={`${helpUi.error} mt-2`}>
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {enquiry.status === 'new' && (
          <button type="button" disabled={busy} className={`${helpUi.link} min-h-10`} onClick={() => void move('contacted')}>
            Mark contacted
          </button>
        )}
        <button type="button" disabled={busy} className={`${helpUi.link} min-h-10`} onClick={() => void move('rejected')}>
          Not going ahead
        </button>
        <Link to="/admin/institutions/new" state={{ enquiry }} className={ms.btnSecondary}>
          Create their account
        </Link>
      </div>
    </li>
  );
}

/** The first page for the MySl8te team: what needs an answer, then how each school is doing. */
export function PlatformHome() {
  const { data, error, refetch } = useQuery({
    queryKey: [...PLATFORM_KEY, 'home'],
    queryFn: platformApi.overview,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
    retry: false,
  });

  if (!data) {
    return (
      <PlatformShell title="Home">
        <LoadState what="your home page" error={error ? helpError(error, 'We could not load this page.') : ''} retry={() => void refetch()} />
      </PlatformShell>
    );
  }

  const { tickets, enquiries, schools } = data;
  const others = tickets.open - tickets.passedOn.total - tickets.late.total;
  // Schools that need a look come first, so they are not lost further down a long list.
  const ranked = [...schools].sort((a, b) => Number(!attention(a)) - Number(!attention(b)));
  const suspended = schools.filter((s) => s.workflowState === 'suspended').length;

  return (
    <PlatformShell title="Home">
      <h1 className={helpUi.h1}>{tickets.open > 0 ? `${count(tickets.open, 'request needs', 'requests need')} a reply` : 'No requests are waiting'}</h1>
      <p className={`${ms.body} mt-2`}>
        {count(schools.length, 'school or college', 'schools and colleges')}
        {suspended > 0 && `, ${suspended} suspended`}
      </p>

      <Section id="passed-on" title="Passed on by schools" total={tickets.passedOn.total} link={{ to: '/help/desk?view=escalated', label: 'See all passed on' }}>
        {tickets.passedOn.rows.length > 0 ? (
          <Tickets rows={tickets.passedOn.rows} view="escalated" />
        ) : (
          <p className={`${ms.sheet} px-5 py-5 text-[16px] text-ms-muted`}>No school is waiting for you to take something over.</p>
        )}
      </Section>

      {tickets.late.total > 0 && (
        <Section id="late" title="Other late replies" total={tickets.late.total} link={{ to: '/help/desk?view=late', label: 'See all late' }}>
          <Tickets rows={tickets.late.rows} view="late" />
        </Section>
      )}
      {others > 0 && (
        <p className="mt-5 text-[16px] text-ms-muted">
          {count(others, 'other request is', 'other requests are')} waiting and not late yet.{' '}
          <Link to="/help/desk" className={helpUi.link}>
            Open the help desk
          </Link>
        </p>
      )}

      {enquiries.total > 0 && (
        <Section id="enquiries" title="Asked about joining MySl8te" total={enquiries.total}>
          <ul className={`${ms.sheet} divide-y divide-ms-line`}>
            {enquiries.rows.map((e) => (
              <EnquiryRow key={e.id} enquiry={e} />
            ))}
          </ul>
          {enquiries.total > enquiries.rows.length && <p className="mt-3 text-[16px] text-ms-muted">Showing the newest {enquiries.rows.length}. Older ones appear as you deal with these.</p>}
        </Section>
      )}

      <Section id="schools" title="Schools and colleges" link={{ to: '/admin/institutions', label: schools.length > SHOWN ? `See all ${schools.length}` : 'Open Institutions' }}>
        <SchoolList schools={ranked.slice(0, SHOWN)} />
        <Link to="/admin/institutions/new" className={`${ms.btnPrimary} mt-5`}>
          Add a school or college
        </Link>
      </Section>
    </PlatformShell>
  );
}
