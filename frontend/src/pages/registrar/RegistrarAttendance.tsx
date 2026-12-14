import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ru } from './registrarUi';
import { downloadCsv } from './registrarApi';
import { errorMessage, sisPeople, StudentRecord } from './sisPeopleApi';
import { ClassGroup, currentAcademicYear, timetableApi } from './timetableApi';
import {
  LeaveRequest,
  LowRow,
  MonthRegister,
  STATUS_SHORT,
  SchoolDay,
  attendanceApi,
  monthCsv,
  studentName,
  todayIso,
} from './attendanceApi';

type Tab = 'today' | 'low' | 'month' | 'leave';
const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'low', label: 'Below 75%' },
  { id: 'month', label: 'Month register' },
  { id: 'leave', label: 'Leave' },
];

/** Office view of school attendance: today's registers, low attendance, month registers and leave. */
export function RegistrarAttendance() {
  const [tab, setTab] = useState<Tab>('today');
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  useEffect(() => {
    timetableApi
      .classes(currentAcademicYear())
      .then((r) => setClasses(r.data))
      .catch(() => setClasses([]));
  }, []);

  return (
    <div className={ru.page}>
      <div className={ru.headerRow}>
        <div>
          <h1 className={ru.title}>Attendance</h1>
          <p className={ru.subtitle}>Class teachers take the register each morning. Parents with an app login hear about an absence straight away.</p>
        </div>
        <div className="flex gap-2">
          <Link to="/parent-messages" className={ru.btnSecondary}>
            Parent messages
          </Link>
          <Link to="/class-register" className={ru.btnPrimary}>
            Take a register
          </Link>
        </div>
      </div>
      <div className={ru.tabRow} role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? ru.tabActive : ru.tab} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'today' && <TodayTab />}
      {tab === 'low' && <LowTab />}
      {tab === 'month' && <MonthTab classes={classes} />}
      {tab === 'leave' && <LeaveTab classes={classes} />}
    </div>
  );
}

function TodayTab() {
  const [date, setDate] = useState(todayIso());
  const [data, setData] = useState<SchoolDay | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    attendanceApi
      .today(date)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load attendance')));
  }, [date]);

  const marked = data?.classes.filter((c) => c.marked) || [];
  const present = marked.reduce((n, c) => n + (c.counts ? c.counts.present + c.counts.late : 0), 0);
  const total = marked.reduce((n, c) => n + (c.counts ? Object.values(c.counts).reduce((a, b) => a + b, 0) : 0), 0);

  return (
    <div className="space-y-4">
      <label className={ru.label}>
        Date
        <input aria-label="Date" type="date" className={`${ru.input} max-w-xs`} value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
      </label>
      {error && <div className={ru.alertError}>{error}</div>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className={ru.kpi}>
              <div className={ru.kpiLabel}>Registers taken</div>
              <div className={ru.kpiValue}>
                {marked.length}/{data.classes.length}
              </div>
            </div>
            <div className={ru.kpi}>
              <div className={ru.kpiLabel}>Present</div>
              <div className={ru.kpiValue}>{total ? `${Math.round((present / total) * 100)}%` : '–'}</div>
            </div>
            <div className={ru.kpi}>
              <div className={ru.kpiLabel}>Absent</div>
              <div className={ru.kpiValue}>{data.absentees.length}</div>
            </div>
          </div>
          {data.notMarked.length > 0 && <div className={ru.alertInfo}>Not taken yet: {data.notMarked.join(', ')}</div>}
          <div className={ru.card}>
            <div className={ru.cardTitle}>Absent</div>
            {!data.absentees.length ? (
              <p className={ru.muted}>No one is marked absent.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {data.absentees.map((s) => (
                  <li key={s._id} className="flex justify-between py-1.5">
                    <Link className={ru.link} to={`/registrar/records/${s._id}`}>
                      {studentName(s)}
                    </Link>
                    <span className={ru.muted}>
                      {s.classLevel}
                      {s.section ? `-${s.section}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function LowTab() {
  const [threshold, setThreshold] = useState(75);
  const [from, setFrom] = useState('');
  const [rows, setRows] = useState<LowRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    attendanceApi
      .low({ threshold, from: from || undefined })
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the list')));
  }, [threshold, from]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <label className={ru.label}>
          Below (%)
          <input aria-label="Threshold" type="number" min={1} max={100} className={`${ru.input} w-28`} value={threshold} onChange={(e) => setThreshold(Number(e.target.value) || 75)} />
        </label>
        <label className={ru.label}>
          Since
          <input aria-label="Since" type="date" className={ru.input} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {rows && (
        <div className={ru.list}>
          {!rows.length && <div className={ru.empty}>No enrolled student is below {threshold}%.</div>}
          {rows.map((r) => (
            <div key={r.studentId} className={`${ru.listItem} flex justify-between`}>
              <Link className={ru.link} to={`/registrar/records/${r.studentId}`}>
                {studentName(r.student)}
              </Link>
              <span>
                <span className={ru.muted}>
                  {r.student.classLevel}
                  {r.student.section ? `-${r.student.section}` : ''} · {r.daysCounted} days
                </span>{' '}
                <span className={r.percent < 60 ? ru.pillWarn : ru.pill}>{r.percent}%</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MonthTab({ classes }: { classes: ClassGroup[] }) {
  const [classId, setClassId] = useState('');
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [data, setData] = useState<MonthRegister | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!classId && classes.length) setClassId(classes[0]._id);
  }, [classes, classId]);
  useEffect(() => {
    if (!classId) return;
    setError('');
    attendanceApi
      .month(classId, month)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the register')));
  }, [classId, month]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className={ru.label}>
          Class
          <select aria-label="Class" className={ru.select} value={classId} onChange={(e) => setClassId(e.target.value)}>
            {classes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className={ru.label}>
          Month
          <input aria-label="Month" type="month" className={ru.input} value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        {data && (
          <button className={ru.btnSecondary} onClick={() => downloadCsv(`attendance-${data.class.label}-${data.month}.csv`, monthCsv(data))}>
            Download CSV
          </button>
        )}
      </div>
      {!classes.length && <p className={ru.muted}>Set up classes under Timetable first.</p>}
      {error && <div className={ru.alertError}>{error}</div>}
      {data && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <table className="min-w-full text-xs" aria-label="Month register">
            <thead>
              <tr>
                <th className="p-2 text-left">Student</th>
                {data.days.map((d) => (
                  <th key={d} className="p-1 text-center">
                    {d.slice(8)}
                  </th>
                ))}
                <th className="p-2 text-right">%</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.student._id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="whitespace-nowrap p-2">{studentName(r.student)}</td>
                  {r.marks.map((m, i) => (
                    <td key={i} className={`p-1 text-center ${m === 'absent' ? 'font-semibold text-red-600' : 'text-slate-600'}`}>
                      {m ? STATUS_SHORT[m] : ''}
                    </td>
                  ))}
                  <td className={`p-2 text-right font-medium ${r.percent !== null && r.percent < 75 ? 'text-red-600' : ''}`}>{r.percent ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.days.length && <div className={ru.empty}>No registers taken this month.</div>}
        </div>
      )}
    </div>
  );
}

function LeaveTab({ classes }: { classes: ClassGroup[] }) {
  const [status, setStatus] = useState('pending');
  const [classId, setClassId] = useState('');
  const [rows, setRows] = useState<LeaveRequest[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<StudentRecord[]>([]);
  const [form, setForm] = useState({ studentId: '', studentLabel: '', fromDate: todayIso(), toDate: todayIso(), reason: '', type: 'sick' });

  const load = () =>
    attendanceApi
      .leave({ status: status || undefined, classId: classId || undefined })
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load leave')));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, classId]);

  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => {
      sisPeople
        .list({ search: q.trim(), limit: 8 })
        .then((r) => setFound(r.data))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const decide = async (id: string, s: 'approved' | 'rejected') => {
    try {
      await attendanceApi.decideLeave(id, s);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update the request'));
    }
  };

  const record = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await attendanceApi.requestLeave({ studentId: form.studentId, fromDate: form.fromDate, toDate: form.toDate, reason: form.reason, type: form.type });
      setNotice(`Leave recorded for ${form.studentLabel}.`);
      setForm({ ...form, studentId: '', studentLabel: '', reason: '' });
      setQ('');
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not record the leave'));
    }
  };

  return (
    <div className="space-y-4">
      {error && <div className={ru.alertError}>{error}</div>}
      {notice && <div className={ru.alertOk}>{notice}</div>}
      <form className={ru.card} onSubmit={record}>
        <div className={ru.cardTitle}>Record leave</div>
        <p className={ru.muted}>Leave the Office records is approved straight away and shows on the register.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={ru.label}>
            Student
            {form.studentId ? (
              <div className="mt-1 flex items-center gap-2">
                <span className={ru.pill}>{form.studentLabel}</span>
                <button type="button" className={ru.btnGhost} onClick={() => setForm({ ...form, studentId: '', studentLabel: '' })}>
                  Change
                </button>
              </div>
            ) : (
              <>
                <input aria-label="Find student" className={ru.input} placeholder="Name or admission no." value={q} onChange={(e) => setQ(e.target.value)} />
                {found.length > 0 && (
                  <ul className="mt-1 rounded-lg border border-slate-200 bg-white text-sm dark:border-slate-700 dark:bg-slate-900">
                    {found.map((s) => (
                      <li key={s._id}>
                        <button
                          type="button"
                          className="w-full px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                          onClick={() => setForm({ ...form, studentId: s._id, studentLabel: `${studentName(s)} (${s.classLevel || ''}${s.section ? `-${s.section}` : ''})` })}
                        >
                          {studentName(s)} · {s.admissionNumber}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </label>
          <label className={ru.label}>
            Type
            <select aria-label="Leave type" className={ru.select} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="sick">Sick</option>
              <option value="family">Family</option>
              <option value="travel">Travel</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className={ru.label}>
            From
            <input aria-label="From" type="date" className={ru.input} value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value })} />
          </label>
          <label className={ru.label}>
            To
            <input aria-label="To" type="date" className={ru.input} value={form.toDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} />
          </label>
          <label className={`${ru.label} sm:col-span-2`}>
            Reason
            <input aria-label="Reason" className={ru.input} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </label>
        </div>
        <div className="mt-3 flex justify-end">
          <button className={ru.btnPrimary} type="submit" disabled={!form.studentId || !form.reason.trim()}>
            Record leave
          </button>
        </div>
      </form>

      <div className="flex flex-wrap gap-3">
        <label className={ru.label}>
          Status
          <select aria-label="Status" className={ru.select} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="pending">Waiting</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="">All</option>
          </select>
        </label>
        <label className={ru.label}>
          Class
          <select aria-label="Leave class" className={ru.select} value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={ru.list}>
        {!rows.length && <div className={ru.empty}>No leave requests here.</div>}
        {rows.map((l) => (
          <div key={l._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
            <span>
              <strong>{studentName(l.student)}</strong>{' '}
              <span className={ru.muted}>
                {l.fromDate.slice(0, 10)}
                {l.toDate.slice(0, 10) !== l.fromDate.slice(0, 10) ? ` to ${l.toDate.slice(0, 10)}` : ''} · {l.type} · {l.reason}
              </span>
            </span>
            {l.status === 'pending' ? (
              <span className="flex gap-2">
                <button className={ru.btnSecondary} onClick={() => decide(l._id, 'approved')}>
                  Approve
                </button>
                <button className={ru.btnDanger} onClick={() => decide(l._id, 'rejected')}>
                  Reject
                </button>
              </span>
            ) : (
              <span className={l.status === 'approved' ? ru.pillOk : ru.pillOff}>{l.status}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default RegistrarAttendance;
