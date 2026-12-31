import { compareClasses } from '../../utils/classOrder';
import { localDay } from '../../utils/localDateTime';
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useTab } from '../registrar/useTab';
import { ru } from '../registrar/registrarUi';
import { downloadCsv } from '../registrar/registrarApi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { DuesRow, MODES, OnlineToCheck, Payment, Receipt, Summary, classOf, dateIn, feesApi, inr, nameOf, saveBlob } from './feesApi';
import { FeesCollect } from './FeesCollect';
import { FeesSetup } from './FeesSetup';
import { ReceiptView } from './ReceiptView';
import { ReportBuilder } from '../insights/Insights';
import { words } from '../../utils/plainText';

type Tab = 'overview' | 'collect' | 'dues' | 'receipts' | 'reports' | 'setup';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'collect', label: 'Collect' },
  { id: 'dues', label: 'Dues' },
  { id: 'receipts', label: 'Receipts' },
  { id: 'reports', label: 'Reports' },
  { id: 'setup', label: 'Set up' },
];

const todayIso = () => localDay();
const monthStart = () => `${todayIso().slice(0, 8)}01`;

/** The fees desk, for the accountant (on its own) and the Office (inside the Office pages). */
export function FeesDesk({ standalone = false }: { standalone?: boolean }) {
  const { user, logout } = useAuth();
  const r = String(user?.role || '');
  const canWrite = r === 'accountant' || r === 'admin';
  const isAdmin = r === 'admin';
  const [tab, setTab] = useTab<Tab>(TABS.map((t) => t.id), 'overview');
  const [openStudent, setOpenStudent] = useState<string | undefined>();

  return (
    <div className={standalone ? 'mx-auto w-full max-w-6xl space-y-4 px-4 py-6' : ru.page}>
      <div className="flex flex-wrap items-start justify-between gap-2 print:hidden">
        <div>
          <h1 className={ru.title}>Fees</h1>
          <p className={ru.subtitle}>{canWrite ? 'Bills, payments, receipts and dues.' : 'Bills, payments and dues (view only).'}</p>
        </div>
        {standalone && (
          <button className={ru.btnGhost} onClick={() => void logout()}>
            Sign out
          </button>
        )}
      </div>
      <div className={`${ru.tabRow} print:hidden`} role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? ru.tabActive : ru.tab} onClick={() => (setTab(t.id), setOpenStudent(undefined))}>
            {t.id === 'collect' && !canWrite ? 'Find a student' : t.label}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview canWrite={canWrite} />}
      {tab === 'collect' && <FeesCollect key={openStudent || 'none'} canWrite={canWrite} isAdmin={isAdmin} initialStudentId={openStudent} />}
      {tab === 'dues' && <Dues canWrite={canWrite} onOpen={(id) => (setOpenStudent(id), setTab('collect'))} />}
      {tab === 'receipts' && <ReceiptsList canWrite={canWrite} />}
      {tab === 'reports' && <ReportBuilder />}
      {tab === 'setup' && <FeesSetup canWrite={canWrite} />}
    </div>
  );
}

/**
 * Online payments the gateway took but that are not on a receipt (the bills were paid at the counter
 * before the online payment arrived). Shown only when there are some, with two plain choices.
 */
function OnlineToCheckCard({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<OnlineToCheck[]>([]);
  const [busy, setBusy] = useState('');
  const [refunding, setRefunding] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const load = () =>
    feesApi
      .onlineToCheck()
      .then((r) => setRows(r.data))
      .catch(() => setRows([]));
  useEffect(() => {
    void load();
  }, []);
  if (!rows.length && !ok) return null;

  const record = async (row: OnlineToCheck) => {
    setBusy(row._id);
    setError('');
    setOk('');
    try {
      await feesApi.onlineRecord(row._id);
      setOk(`${inr(row.amount)} from ${row.student.name} is now on a receipt.`);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not record it'));
    } finally {
      setBusy('');
    }
  };
  const refunded = async (row: OnlineToCheck) => {
    setBusy(row._id);
    setError('');
    setOk('');
    try {
      await feesApi.onlineRefunded(row._id, note);
      setOk(`Marked ${inr(row.amount)} for ${row.student.name} as refunded.`);
      setRefunding('');
      setNote('');
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save it'));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className={ru.card}>
      <div className={ru.cardTitle}>Online payments to check{rows.length ? ` (${rows.length})` : ''}</div>
      <p className={`${ru.muted} mt-1 text-sm`}>
        A parent paid online, but those bills had already been paid. Add the next bill and press “Put on a bill”, or refund it from the payment gateway and mark it refunded.
      </p>
      {error && <div className={`${ru.alertError} mt-2`}>{error}</div>}
      {ok && <div className={`${ru.alertOk} mt-2`}>{ok}</div>}
      <ul className={`${ru.list} mt-2`}>
        {rows.map((row) => (
          <li key={row._id} className="space-y-2 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>{inr(row.amount)}</strong> from {row.student.name}
                {row.student.classLabel ? ` (${row.student.classLabel})` : ''}
                <div className={`${ru.muted} text-xs`}>
                  Paid {new Date(row.paidAt).toLocaleDateString()} · Payment {row.paymentId}
                </div>
              </div>
              {canWrite && (
                <div className="flex gap-2">
                  <button className={ru.btnPrimary} disabled={busy === row._id} onClick={() => void record(row)}>
                    Put on a bill
                  </button>
                  <button className={ru.btnSecondary} disabled={busy === row._id} onClick={() => (setRefunding(refunding === row._id ? '' : row._id), setNote(''))}>
                    Refunded
                  </button>
                </div>
              )}
            </div>
            {refunding === row._id && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={`${ru.field} flex-1`}
                  placeholder="Refund reference or a short note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  aria-label="Refund note"
                />
                <button className={ru.btnPrimary} disabled={!note.trim() || busy === row._id} onClick={() => void refunded(row)}>
                  Save
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Overview({ canWrite }: { canWrite: boolean }) {
  const [data, setData] = useState<Summary | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    feesApi
      .summary()
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the summary')));
    feesApi
      .gateway()
      .then((r) => setOnline(r.data.online))
      .catch(() => setOnline(null));
  }, []);
  if (error) return <div className={ru.alertError}>{error}</div>;
  if (!data) return null;
  const max = Math.max(1, ...data.byDay.map((d) => d.amount));
  return (
    <div className="space-y-4">
      <OnlineToCheckCard canWrite={canWrite} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={ru.kpi}>
          <div className={ru.kpiLabel}>Collected, last 30 days</div>
          <div className={ru.kpiValue}>{inr(data.collected)}</div>
        </div>
        <div className={ru.kpi}>
          <div className={ru.kpiLabel}>Overdue</div>
          <div className={ru.kpiValue}>{inr(data.overdue.amount)}</div>
          <div className={`${ru.muted} text-xs`}>{data.overdue.students} students</div>
        </div>
        <div className={ru.kpi}>
          <div className={ru.kpiLabel}>Due later</div>
          <div className={ru.kpiValue}>{inr(data.upcoming.amount)}</div>
          <div className={`${ru.muted} text-xs`}>{data.upcoming.students} students</div>
        </div>
      </div>
      {online === false && <div className={ru.alertInfo}>Online payment is not switched on yet, so parents pay at the counter. It needs the school’s payment gateway account.</div>}
      <div className={ru.card}>
        <div className={ru.cardTitle}>By payment method</div>
        <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-3">
          {!data.byMode.length && <li className={ru.muted}>No payments yet.</li>}
          {data.byMode.map((m) => (
            <li key={m._id}>
              {MODES[m._id] || m._id}: <strong>{inr(m.amount)}</strong> <span className={ru.muted}>({m.count})</span>
            </li>
          ))}
        </ul>
        {data.byDay.length > 0 && (
          <div className="mt-4 flex h-24 items-end gap-1" aria-label="Collections by day">
            {data.byDay.map((d) => (
              <div key={d._id} title={`${d._id}: ${inr(d.amount)}`} className="flex-1 rounded-t bg-sky-600/80" style={{ height: `${Math.max(4, (d.amount / max) * 100)}%` }} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Dues({ canWrite, onOpen }: { canWrite: boolean; onOpen: (studentId: string) => void }) {
  const [classLevel, setClassLevel] = useState('');
  const [classes, setClasses] = useState<string[]>([]);
  const [data, setData] = useState<{ total: number; lateFees: number; students: number; rows: DuesRow[] } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    feesApi
      .classes()
      .then((r) => setClasses([...new Set(r.data.map((c) => c.classLevel))].sort(compareClasses)))
      .catch(() => setClasses([]));
  }, []);
  const load = () =>
    feesApi
      .dues({ classLevel: classLevel || undefined, includeUpcoming: '1' })
      .then((r) => (setData(r.data), setPicked([])))
      .catch((err) => setError(errorMessage(err, 'Could not load dues')));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classLevel]);

  const csv = useMemo(() => {
    if (!data) return '';
    const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    return [
      ['Admission no.', 'Name', 'Class', 'Balance', 'Late fee', 'Oldest due', 'Parent', 'Phone'].map(q).join(','),
      ...data.rows.map((r) =>
        [r.student.admissionNumber, nameOf(r.student), classOf(r.student), (r.balance / 100).toFixed(2), (r.lateFee / 100).toFixed(2), String(r.oldestDue).slice(0, 10), r.contact?.firstName || '', r.contact?.phone || '']
          .map(q)
          .join(',')
      ),
    ].join('\r\n');
  }, [data]);

  const remind = async () => {
    setError('');
    try {
      const r = await feesApi.remind({ studentIds: picked.length ? picked : undefined, classLevel: classLevel || undefined });
      setMsg(
        `Reminders sent for ${r.data.students} students (${r.data.inApp} in the app, ${r.data.emails} by email).` +
          (r.data.skippedRecentlyReminded ? ` ${r.data.skippedRecentlyReminded} were reminded in the last day and skipped.` : '')
      );
      void load();
    } catch (err) {
      setError(errorMessage(err, 'Could not send reminders'));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className={ru.label}>
          Class
          <select aria-label="Dues class" className={ru.select} value={classLevel} onChange={(e) => setClassLevel(e.target.value)}>
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        {data && (
          <button className={ru.btnSecondary} onClick={() => downloadCsv(`fee-dues-${todayIso()}.csv`, csv)}>
            Download list
          </button>
        )}
        {canWrite && data && data.rows.length > 0 && (
          <button className={ru.btnPrimary} onClick={remind}>
            {picked.length ? `Remind ${picked.length} selected` : 'Remind everyone in this list'}
          </button>
        )}
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      {data && (
        <>
          <p className={ru.muted}>
            {data.students} students still to pay {inr(data.total)}
            {data.lateFees ? ` plus ${inr(data.lateFees)} in late fees` : ''}.
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <table className="min-w-full text-sm" aria-label="Dues">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  {canWrite && <th className="p-2" />}
                  <th className="p-2">Student</th>
                  <th className="p-2">Class</th>
                  <th className="p-2 text-right">Balance</th>
                  <th className="p-2 text-right">Late fee</th>
                  <th className="p-2">Oldest due</th>
                  <th className="p-2">Parent</th>
                  <th className="p-2">Reminded</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={String(r.studentId)} className="border-t border-slate-100 dark:border-slate-800">
                    {canWrite && (
                      <td className="p-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${nameOf(r.student)}`}
                          checked={picked.includes(String(r.studentId))}
                          onChange={() => setPicked((p) => (p.includes(String(r.studentId)) ? p.filter((x) => x !== String(r.studentId)) : [...p, String(r.studentId)]))}
                        />
                      </td>
                    )}
                    <td className="p-2">
                      <button className={ru.link} onClick={() => onOpen(String(r.studentId))}>
                        {nameOf(r.student)}
                      </button>
                    </td>
                    <td className="p-2">{classOf(r.student)}</td>
                    <td className="p-2 text-right">{inr(r.balance)}</td>
                    <td className="p-2 text-right">{r.lateFee ? inr(r.lateFee) : '—'}</td>
                    <td className="p-2">{dateIn(r.oldestDue)}</td>
                    <td className="p-2">
                      {r.contact?.firstName || '—'}
                      {r.contact?.phone ? <span className={`${ru.muted} block text-xs`}>{r.contact.phone}</span> : null}
                    </td>
                    <td className="p-2 text-xs">{r.lastRemindedAt ? dateIn(r.lastRemindedAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.rows.length && <div className={ru.empty}>Nothing overdue.</div>}
          </div>
        </>
      )}
    </div>
  );
}

function ReceiptsList({ canWrite }: { canWrite: boolean }) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayIso());
  const [mode, setMode] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: Payment[]; page: number; pages: number; total: number } | null>(null);
  const [open, setOpen] = useState<Receipt | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    feesApi
      .payments({ from, to, mode: mode || undefined, page })
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load receipts')));
  }, [from, to, mode, page]);

  const exportTally = async (format: 'xml' | 'csv') => {
    setError('');
    try {
      saveBlob(await feesApi.tally(from, to, format), `fee-receipts-${from}-to-${to}.${format}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not export'));
    }
  };

  if (open) {
    return (
      <div className="space-y-3">
        <div className="flex gap-2 print:hidden">
          <button className={ru.btnPrimary} onClick={() => window.print()}>
            Print
          </button>
          <button className={ru.btnSecondary} onClick={() => setOpen(null)}>
            Back
          </button>
        </div>
        <ReceiptView r={open} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className={ru.label}>
          From
          <input aria-label="From" type="date" className={ru.input} value={from} onChange={(e) => (setFrom(e.target.value), setPage(1))} />
        </label>
        <label className={ru.label}>
          To
          <input aria-label="To" type="date" className={ru.input} value={to} onChange={(e) => (setTo(e.target.value), setPage(1))} />
        </label>
        <label className={ru.label}>
          Method
          <select aria-label="Method" className={ru.select} value={mode} onChange={(e) => (setMode(e.target.value), setPage(1))}>
            <option value="">All</option>
            {Object.entries(MODES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {canWrite && (
          <>
            <button className={ru.btnSecondary} onClick={() => exportTally('xml')}>
              Export to Tally (XML)
            </button>
            <button className={ru.btnGhost} onClick={() => exportTally('csv')}>
              CSV
            </button>
          </>
        )}
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {data && (
        <>
          <p className={ru.muted}>Total received: {inr(data.total)}</p>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <table className="min-w-full text-sm" aria-label="Receipts">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="p-2">Receipt</th>
                  <th className="p-2">Date</th>
                  <th className="p-2">Student</th>
                  <th className="p-2">Method</th>
                  <th className="p-2 text-right">Amount</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((p) => (
                  <tr key={p._id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="p-2">
                      <button className={ru.link} onClick={() => feesApi.receipt(p._id).then((r) => setOpen(r.data))}>
                        {p.receiptNumber}
                      </button>
                    </td>
                    <td className="p-2">{dateIn(p.paidOn)}</td>
                    <td className="p-2">
                      {nameOf(p.student)} <span className={ru.muted}>{classOf(p.student)}</span>
                    </td>
                    <td className="p-2">
                      {MODES[p.mode] || p.mode}
                      {p.reference ? <span className={`${ru.muted} block text-xs`}>{p.reference}</span> : null}
                    </td>
                    <td className="p-2 text-right">{inr(p.amount)}</td>
                    <td className="p-2">{p.status === 'valid' ? <span className={ru.pillOk}>Valid</span> : <span className={ru.pillOff}>{words(p.status)}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.rows.length && <div className={ru.empty}>No receipts in these dates.</div>}
          </div>
          {data.pages > 1 && (
            <div className="flex items-center gap-2">
              <button className={ru.btnSecondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <span className={ru.muted}>
                Page {data.page} of {data.pages}
              </span>
              <button className={ru.btnSecondary} disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default FeesDesk;
