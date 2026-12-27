import React, { useEffect, useState } from 'react';
import { errorMessage } from '../registrar/sisPeopleApi';
import { WarningRow, classLabel, studentName, welfareApi } from '../registrar/welfareApi';
import { Mark, useUi } from './welfareUi';

const LEVEL_TEXT: Record<WarningRow['level'], string> = { high: 'Needs attention', watch: 'Keep an eye' };
const PANEL_ROWS = 5;

function Level({ level }: { level: WarningRow['level'] }) {
  const ui = useUi();
  return (
    <span className={`${ui.text} inline-flex items-center gap-2`}>
      <Mark tone={level === 'high' ? 'high' : 'low'} />
      {LEVEL_TEXT[level]}
    </span>
  );
}

/** The students most in need of a check-in, shown beside the conduct list. The tab has everyone. */
export function CheckOnPanel({ onShowAll }: { onShowAll: () => void }) {
  const ui = useUi();
  const [rows, setRows] = useState<WarningRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    welfareApi
      .earlyWarning({ days: 30 })
      .then((res) => current && setRows(res.data.rows ?? []))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, []);

  return (
    <aside aria-label="Students to check on" className={`${ui.sheet} hidden lg:block`}>
      <div className={`${ui.popoverLine} px-5 py-4`}>
        <h2 className="text-[18px] font-semibold leading-snug text-ms-ink">Students to check on</h2>
        <p className={ui.meta}>From the last 30 days</p>
      </div>
      {rows && rows.length > 0 ? (
        <>
          <ul className={ui.divide}>
            {rows.slice(0, PANEL_ROWS).map((row) => (
              <li key={row.student._id} className="px-5 py-4">
                <p className={`${ui.name} break-words`}>
                  {studentName(row.student)}, {classLabel(row.student)}
                </p>
                <p className="mt-0.5">
                  <Level level={row.level} />
                </p>
                <ul className={`${ui.meta} mt-1`}>
                  {row.flags.map((flag) => (
                    <li key={flag.code}>{flag.text}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <div className="border-t border-ms-line px-5 py-4">
            <button type="button" onClick={onShowAll} className={ui.cardAction}>
              {rows.length > PANEL_ROWS ? `See all ${rows.length} students` : 'Open early warning'}
            </button>
          </div>
        </>
      ) : (
        <p className={`${ui.meta} px-5 py-6`}>
          {failed ? "This list didn't load. Open Early warning to try again." : rows ? 'No students flagged.' : 'Loading…'}
        </p>
      )}
    </aside>
  );
}

export function WarningTab() {
  const ui = useUi();
  const [rows, setRows] = useState<WarningRow[] | null>(null);
  const [days, setDays] = useState(30);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setRows(null);
    setError('');
    welfareApi
      .earlyWarning({ days })
      .then((res) => current && setRows(res.data.rows ?? []))
      .catch((err) => current && setError(errorMessage(err, 'Could not load early warning')));
    return () => {
      current = false;
    };
  }, [days]);

  const text = filter.trim().toLowerCase();
  const shown = (rows ?? []).filter(
    ({ student }) =>
      !text || classLabel(student).toLowerCase().includes(text) || studentName(student).toLowerCase().includes(text)
  );

  return (
    <section aria-label="Early warning" className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <label className={`${ui.label} w-full sm:w-64`}>
          Class or name
          <input className={ui.input} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="e.g. 9-A" />
        </label>
        <label className={`${ui.label} w-full sm:w-40`}>
          Looking back
          <select className={ui.select} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[30, 60, 90].map((option) => (
              <option key={option} value={option}>
                {option} days
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className={`${ui.meta} max-w-[90ch]`}>
        Built from attendance, exam marks, online assignments and LMS sign-ins, and conduct concerns. It is a prompt to check in, not a
        judgement.
      </p>
      {error && (
        <p role="alert" className={ui.alertError}>
          {error}
        </p>
      )}
      {!error && shown.length === 0 && (
        <p role="status" className={`${ui.sheet} ${ui.text} px-6 py-14 text-center`}>
          {rows === null ? 'Loading…' : 'No students flagged.'}
        </p>
      )}
      {shown.length > 0 && (
        <ul className={`${ui.sheet} ${ui.divide}`}>
          {shown.map((row) => (
            <li key={row.student._id} className={`${ui.row} grid gap-x-8 gap-y-2 sm:grid-cols-[minmax(0,1fr)_180px_minmax(0,1.6fr)]`}>
              <div className="min-w-0">
                <p className={`${ui.name} break-words`}>{studentName(row.student)}</p>
                <p className={ui.meta}>{[classLabel(row.student), row.student.admissionNumber].filter(Boolean).join(', ')}</p>
              </div>
              <div>
                <Level level={row.level} />
              </div>
              <ul className={`${ui.text} space-y-0.5`}>
                {row.flags.map((flag) => (
                  <li key={flag.code}>{flag.text}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
