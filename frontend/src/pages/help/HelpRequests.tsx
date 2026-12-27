import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { ms } from '../../styles/ms';
import { ASKER_STATUS, formatDayTime, helpApi, helpError, type RequestSummary } from './helpApi';
import { helpUi } from './helpUi';
import { useTitle } from './HelpLayout';

export function HelpRequests() {
  useTitle('Your requests');
  const [rows, setRows] = useState<RequestSummary[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    helpApi
      .mine()
      .then(setRows)
      .catch((err) => setError(helpError(err, 'We could not load your requests.')));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="max-w-[820px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className={helpUi.h1}>Your requests</h1>
        {rows && rows.length > 0 && (
          <Link to="/help/contact" className={helpUi.btn}>
            Contact support
          </Link>
        )}
      </div>
      <div className={`${ms.sheet} mt-7`} aria-live="polite">
        {error ? (
          <div className="px-5 py-6 sm:px-7">
            <p className={helpUi.error}>{error}</p>
            <button type="button" onClick={load} className={`${helpUi.btnQuiet} mt-4`}>
              Try again
            </button>
          </div>
        ) : !rows ? (
          <p className={`${ms.body} px-5 py-6 sm:px-7`}>Loading your requests…</p>
        ) : rows.length === 0 ? (
          <div className="px-5 py-8 sm:px-7">
            <p className={ms.body}>You have not asked for help yet. When you do, your requests and the replies stay here.</p>
            <Link to="/help/contact" className={`${helpUi.btn} mt-5`}>
              Contact support
            </Link>
          </div>
        ) : (
          <ul>
            {rows.map((r) => (
              <li key={r.id} className="border-b border-ms-line last:border-0">
                <Link to={`/help/requests/${r.id}`} className={`${ms.listRow} group`}>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[17px] font-semibold leading-snug">{r.subject}</span>
                    <span className="mt-0.5 block text-[15px] text-ms-muted">
                      <span className={r.status === 'waiting' ? 'font-semibold text-ms-ink' : ''}>{ASKER_STATUS[r.status]}</span>
                      {` · Number ${r.number} · ${formatDayTime(r.lastActivityAt)}`}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-ms-muted group-hover:text-ms-accent" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
