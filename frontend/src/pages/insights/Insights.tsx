import React, { useCallback, useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { downloadCsv } from '../registrar/registrarApi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { MODE_TEXT, Overview, ReportColumn, ReportFilters, ReportResult, STAGE_TEXT, SavedReport, inr, insightsApi } from '../registrar/insightsApi';

type Tab = 'overview' | 'reports';

/** The principal's page: a school overview and custom student reports. */
export function Insights() {
  const [tab, setTab] = useState<Tab>('overview');
  return (
    <div className="space-y-4">
      <div>
        <h1 className={ru.title}>School overview</h1>
        <p className={ru.subtitle}>Today at a glance, and student lists you can build and download.</p>
      </div>
      <div role="tablist" className={ru.tabRow}>
        {(
          [
            ['overview', 'Today'],
            ['reports', 'Custom reports'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'overview' ? <OverviewPanel /> : <ReportBuilder />}
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className={ru.kpi}>
      <div className={ru.kpiLabel}>{label}</div>
      <div className={ru.kpiValue}>{value}</div>
      {note && <div className={`${ru.muted} text-xs`}>{note}</div>}
    </div>
  );
}

/** Simple bars, one colour, value on hover and as text for screen readers. */
function Bars({ label, items }: { label: string; items: { key: string; value: number | null; text: string; short: string }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value || 0));
  return (
    <figure>
      <div className="flex h-28 items-end gap-1" role="img" aria-label={label}>
        {items.map((i) => (
          <div key={i.key} title={i.text} className="flex flex-1 flex-col items-center justify-end">
            <div className={i.value === null ? 'w-full rounded-t bg-slate-200 dark:bg-slate-700' : 'w-full rounded-t bg-sky-600/80'} style={{ height: `${i.value === null ? 4 : Math.max(4, (i.value / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-[10px] text-slate-500">
        {items.map((i) => (
          <span key={i.key} className="flex-1 truncate text-center">
            {i.short}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">{items.map((i) => i.text).join('; ')}</figcaption>
    </figure>
  );
}

export function OverviewPanel() {
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    insightsApi
      .overview()
      .then((r) => setO(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the overview')));
  }, []);
  if (error) return <p className={ru.alertError}>{error}</p>;
  if (!o) return <p className="text-sm text-slate-500">Loading…</p>;
  const a = o.attendance;
  const m = o.money;
  return (
    <div className="space-y-4">
      {o.students && a && (
        <div className="grid gap-3 sm:grid-cols-4">
          <Kpi label="Students" value={o.students.enrolled} note={`${o.students.joinedThisYear} joined, ${o.students.leftThisYear} left this year`} />
          <Kpi label="Attendance today" value={a.today.percent === null ? '–' : `${a.today.percent}%`} note={`${a.today.absent} absent`} />
          <Kpi label="Registers marked" value={`${a.today.classesMarked} of ${a.today.classesTotal}`} note={a.today.notMarked.length ? `Not yet: ${a.today.notMarked.slice(0, 6).join(', ')}${a.today.notMarked.length > 6 ? '…' : ''}` : 'All done'} />
          {o.welfare && <Kpi label="Open concerns" value={o.welfare.openConcerns} note={`${o.welfare.seriousOpen} serious · ${o.welfare.sickRoomToday} in sick room today`} />}
        </div>
      )}
      {m && (
        <div className="grid gap-3 sm:grid-cols-4">
          <Kpi label="Fees collected today" value={inr(m.collectedToday)} note={`${m.receiptsToday} receipts`} />
          <Kpi label="This month" value={inr(m.collectedMonth)} note={`${inr(m.collectedYear)} this year`} />
          <Kpi label="Overdue" value={inr(m.overdue)} note={`${m.overdueStudents} students`} />
          <Kpi label="Still to collect" value={inr(m.outstanding)} />
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {a && (
          <section className={ru.card}>
            <h3 className={ru.cardTitle}>Attendance, last 14 days</h3>
            <Bars
              label="Attendance by day"
              items={a.trend.map((d) => ({ key: d.date, value: d.percent, text: `${d.date}: ${d.percent === null ? 'not marked' : `${d.percent}%`}`, short: d.date.slice(8) }))}
            />
          </section>
        )}
        {m && (
          <section className={ru.card}>
            <h3 className={ru.cardTitle}>Fees collected by month</h3>
            <Bars label="Collections by month" items={m.months.map((x) => ({ key: x.month, value: x.amount, text: `${x.month}: ${inr(x.amount)}`, short: x.month.slice(5) }))} />
            <p className="mt-2 text-xs text-slate-600">
              This month by method:{' '}
              {Object.keys(m.byMode).length
                ? Object.entries(m.byMode)
                    .map(([k, v]) => `${MODE_TEXT[k] || k} ${inr(v)}`)
                    .join(' · ')
                : 'no payments yet'}
            </p>
          </section>
        )}
        {o.students && (
          <section className={ru.card}>
            <h3 className={ru.cardTitle}>Students by class</h3>
            <table className="mt-2 w-full text-sm">
              <tbody>
                {o.students.byClass.map((c) => (
                  <tr key={c.classLevel} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1">Class {c.classLevel}</td>
                    <td className="w-2/3">
                      <div className="h-2 rounded bg-sky-600/80" style={{ width: `${(c.count / Math.max(1, ...o.students!.byClass.map((x) => x.count))) * 100}%` }} />
                    </td>
                    <td className="pl-2 text-right tabular-nums">{c.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-600">
              {Object.entries(o.students.byGender)
                .map(([g, n]) => `${g === 'undisclosed' ? 'Not given' : g[0].toUpperCase() + g.slice(1)} ${n}`)
                .join(' · ')}
            </p>
          </section>
        )}
        {o.admissions && (
          <section className={ru.card}>
            <h3 className={ru.cardTitle}>Admissions this year</h3>
            {o.admissions.total === 0 ? (
              <p className="mt-2 text-sm text-slate-500">No applications yet.</p>
            ) : (
              <ul className="mt-2 grid grid-cols-2 gap-1 text-sm">
                {Object.entries(STAGE_TEXT)
                  .filter(([k]) => o.admissions!.stages[k])
                  .map(([k, label]) => (
                    <li key={k}>
                      {label}: <strong>{o.admissions!.stages[k]}</strong>
                    </li>
                  ))}
              </ul>
            )}
          </section>
        )}
        {o.campus && (
          <section className={ru.card}>
            <h3 className={ru.cardTitle}>Campus</h3>
            <ul className="mt-2 grid grid-cols-2 gap-1 text-sm">
              <li>
                Bus: <strong>{o.campus.busRiders}</strong> riders, {o.campus.busSeats} seats on {o.campus.busRoutes} routes
              </li>
              <li>
                Hostel: <strong>{o.campus.hostelOccupied}</strong> of {o.campus.hostelBeds} beds
              </li>
              <li>
                Library books overdue: <strong>{o.campus.overdueBooks}</strong>
              </li>
              <li>
                Purchase requests waiting: <strong>{o.campus.pendingPurchaseRequests}</strong>
              </li>
              <li>
                Certificates this month: <strong>{o.campus.certificatesMonth}</strong>
              </li>
              {o.welfare && (
                <li>
                  Merits this month: <strong>{o.welfare.meritsMonth}</strong>
                </li>
              )}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

const FILTER_LABEL: Record<string, string> = {
  classLevel: 'Class is',
  section: 'Section is',
  status: 'Status is',
  gender: 'Gender is',
  socialCategory: 'Category is',
  house: 'House is',
  attendanceBelow: 'Attendance below (%)',
  usesBus: 'Uses the bus',
  inHostel: 'Lives in hostel',
  feeOverdueOnly: 'Only students with overdue fees',
};
const CHOICES: Record<string, [string, string][]> = {
  status: [
    ['', 'Enrolled'],
    ['alumni', 'Alumni'],
    ['withdrawn', 'Withdrawn'],
    ['transferred', 'Transferred'],
  ],
  gender: [
    ['', 'Any'],
    ['female', 'Female'],
    ['male', 'Male'],
    ['other', 'Other'],
  ],
  socialCategory: [
    ['', 'Any'],
    ['general', 'General'],
    ['obc', 'OBC'],
    ['sc', 'SC'],
    ['st', 'ST'],
    ['ews', 'EWS'],
  ],
  usesBus: [
    ['', 'Any'],
    ['yes', 'Yes'],
    ['no', 'No'],
  ],
  inHostel: [
    ['', 'Any'],
    ['yes', 'Yes'],
    ['no', 'No'],
  ],
};

/** Pick columns and filters, see the list, download it as a spreadsheet, and save it for next time. */
export function ReportBuilder() {
  const [cols, setCols] = useState<ReportColumn[]>([]);
  const [filterKeys, setFilterKeys] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>(['admissionNumber', 'name', 'classLevel', 'section']);
  const [filters, setFilters] = useState<ReportFilters>({});
  const [sort, setSort] = useState('');
  const [result, setResult] = useState<ReportResult | null>(null);
  const [saved, setSaved] = useState<SavedReport[]>([]);
  const [current, setCurrent] = useState<SavedReport | null>(null);
  const [saveName, setSaveName] = useState('');
  const [share, setShare] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const loadSaved = useCallback(() => {
    insightsApi
      .saved()
      .then((r) => setSaved(r.data))
      .catch(() => setSaved([]));
  }, []);
  useEffect(() => {
    insightsApi
      .fields()
      .then((r) => {
        setCols(r.data.columns);
        setFilterKeys(r.data.filters);
        const ok = new Set(r.data.columns.map((c) => c.key));
        setChosen((c) => c.filter((k) => ok.has(k)));
      })
      .catch((err) => setError(errorMessage(err, 'Could not load the report fields')));
    loadSaved();
  }, [loadSaved]);
  const spec = () => ({ columns: chosen, filters, sort });
  const run = async () => {
    setError('');
    setNotice('');
    try {
      setResult((await insightsApi.run(spec())).data);
    } catch (err) {
      setError(errorMessage(err, 'Could not run the report'));
    }
  };
  const download = async () => {
    setError('');
    try {
      downloadCsv(`${(current?.name || 'student-report').replace(/[^\w-]+/g, '-')}.csv`, await insightsApi.csv(spec()));
    } catch (err) {
      setError(errorMessage(err, 'Could not download'));
    }
  };
  const save = async () => {
    setError('');
    try {
      const r = await insightsApi.save(current?._id, { ...spec(), name: saveName, shared: share });
      setCurrent(r.data);
      setNotice('Report saved.');
      loadSaved();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  const open = (r: SavedReport) => {
    setCurrent(r);
    setChosen(r.columns);
    setFilters(r.filters || {});
    setSort(r.sort || '');
    setSaveName(r.name);
    setShare(r.shared);
    setResult(null);
  };
  const toggle = (k: string) => setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]));
  const setF = (k: string, v: unknown) => setFilters((f) => ({ ...f, [k]: v === '' ? undefined : v }));
  const label = (k: string) => cols.find((c) => c.key === k)?.label || k;

  return (
    <div className="space-y-4">
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {saved.length > 0 && (
        <section className={ru.card}>
          <h3 className={ru.cardTitle}>Saved reports</h3>
          <ul className="mt-2 flex flex-wrap gap-2 text-sm">
            {saved.map((r) => (
              <li key={r._id} className="flex items-center gap-1">
                <button type="button" className={current?._id === r._id ? ru.btnPrimary : ru.btnSecondary} onClick={() => open(r)}>
                  {r.name}
                </button>
                {r.shared && <span className="text-xs text-slate-500">shared by {r.createdByName || 'staff'}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={`${ru.card} space-y-3`}>
        <fieldset>
          <legend className="text-sm font-semibold">Columns</legend>
          <div className="mt-2 grid gap-1 text-sm sm:grid-cols-3 lg:grid-cols-4">
            {cols.map((c) => (
              <label key={c.key} className="flex items-center gap-2">
                <input type="checkbox" checked={chosen.includes(c.key)} onChange={() => toggle(c.key)} /> {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold">Filters</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-4">
            {filterKeys
              .filter((k) => k !== 'feeOverdueOnly')
              .map((k) =>
                CHOICES[k] ? (
                  <label key={k} className={ru.label}>
                    {FILTER_LABEL[k]}
                    <select className={ru.select} value={String(filters[k as keyof ReportFilters] ?? '')} onChange={(e) => setF(k, e.target.value)}>
                      {CHOICES[k].map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label key={k} className={ru.label}>
                    {FILTER_LABEL[k] || k}
                    <input className={ru.input} inputMode={k === 'attendanceBelow' ? 'numeric' : undefined} value={String(filters[k as keyof ReportFilters] ?? '')} onChange={(e) => setF(k, e.target.value)} />
                  </label>
                )
              )}
          </div>
          {filterKeys.includes('feeOverdueOnly') && (
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={Boolean(filters.feeOverdueOnly)} onChange={(e) => setF('feeOverdueOnly', e.target.checked || undefined)} /> {FILTER_LABEL.feeOverdueOnly}
            </label>
          )}
        </fieldset>
        <div className="flex flex-wrap items-end gap-2">
          <label className={ru.label}>
            Sort by
            <select className={ru.select} value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="">Class and roll number</option>
              {chosen.map((k) => (
                <React.Fragment key={k}>
                  <option value={k}>{label(k)}, low to high</option>
                  <option value={`-${k}`}>{label(k)}, high to low</option>
                </React.Fragment>
              ))}
            </select>
          </label>
          <button type="button" className={ru.btnPrimary} disabled={!chosen.length} onClick={run}>
            Show list
          </button>
          <button type="button" className={ru.btnSecondary} disabled={!chosen.length} onClick={download}>
            Download spreadsheet
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <label className={ru.label}>
            Report name
            <input className={ru.input} value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="e.g. Class 9 fee follow-up" />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} /> Share with the Office
          </label>
          <button type="button" className={ru.btnSecondary} disabled={!saveName.trim() || !chosen.length} onClick={save}>
            {current ? 'Save changes' : 'Save report'}
          </button>
          {current && (
            <>
              <button
                type="button"
                className={ru.btnGhost}
                onClick={() => {
                  setCurrent(null);
                  setSaveName('');
                  setShare(false);
                }}
              >
                Save as new
              </button>
              <button
                type="button"
                className={ru.btnGhost}
                onClick={async () => {
                  setError('');
                  try {
                    await insightsApi.remove(current._id);
                    setCurrent(null);
                    setSaveName('');
                    loadSaved();
                  } catch (err) {
                    setError(errorMessage(err, 'Could not delete'));
                  }
                }}
              >
                Delete report
              </button>
            </>
          )}
        </div>
      </section>
      {result && (
        <section className={ru.card}>
          <p className="text-sm text-slate-600">
            {result.count} students{result.truncated ? ' (first 5,000 shown; narrow the filters)' : ''}
            {result.columns.some((c) => c.key === 'attendancePercent' || c.key === 'daysAbsent') ? ` · attendance over the last ${result.days} days` : ''}
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-500">
                  {result.columns.map((c) => (
                    <th key={c.key} className="py-1 pr-3">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.slice(0, 500).map((r, i) => (
                  <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                    {result.columns.map((c) => (
                      <td key={c.key} className="py-1 pr-3">
                        {String(r[c.key] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.rows.length > 500 && <p className="mt-2 text-xs text-slate-500">Showing 500 here. Download the spreadsheet for all {result.rows.length}.</p>}
        </section>
      )}
    </div>
  );
}

export default Insights;
