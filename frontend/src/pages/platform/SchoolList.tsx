import React from 'react';
import { Link } from 'react-router-dom';
import { ms } from '../../styles/ms';
import { formatDay } from '../help/helpApi';
import { attention, typeLabel, type School } from './platformApi';

const COLUMNS = 'lg:grid-cols-[minmax(0,1fr)_12rem_7rem_9rem_7rem]';

/** Schools and colleges with what needs a look. Used on Home and on Institutions. */
export function SchoolList({ schools }: { schools: School[] }) {
  return (
    <div className={ms.sheet}>
      <div aria-hidden className={`hidden gap-x-5 border-b border-ms-line px-5 py-2.5 text-[15px] text-ms-muted lg:grid ${COLUMNS}`}>
        <span>Name</span>
        <span>Status</span>
        <span className="text-right">People</span>
        <span>Last sign-in</span>
        <span className="text-right">With us</span>
      </div>
      <ul className="divide-y divide-ms-line">
        {schools.map((s) => {
          const flag = attention(s);
          const last = s.stats.lastSignIn ? formatDay(s.stats.lastSignIn) : 'Never';
          return (
            <li key={s._id}>
              <Link
                to={`/admin/institutions/${s._id}`}
                className={`grid gap-x-5 gap-y-1 px-5 py-3.5 text-[16px] leading-snug transition-colors hover:bg-ms-sunk focus-visible:-outline-offset-2 ${COLUMNS}`}
              >
                <span className="min-w-0">
                  <span className="block break-words font-semibold">{s.name}</span>
                  <span className="mt-0.5 block text-[15px] text-ms-muted">
                    {s.code} · {typeLabel(s.institutionMode)}
                  </span>
                </span>
                <span className={flag ? 'font-semibold text-amber-800 dark:text-amber-300' : ''}>{flag || 'Active'}</span>
                <span className="hidden text-right tabular-nums lg:block">{s.stats.people.toLocaleString()}</span>
                <span className={`hidden lg:block ${s.stats.lastSignIn ? '' : 'text-ms-muted'}`}>{last}</span>
                <span className="hidden text-right tabular-nums lg:block">{s.stats.ticketsWithUs || ''}</span>
                <span className="text-[15px] text-ms-muted lg:hidden">
                  {s.stats.people.toLocaleString()} people · Last sign-in: {last.toLowerCase() === 'never' ? 'never' : last}
                  {s.stats.ticketsWithUs > 0 && ` · ${s.stats.ticketsWithUs} with us`}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
