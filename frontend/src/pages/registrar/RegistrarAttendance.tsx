import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { useTab } from './useTab';
import { ru } from './registrarUi';
import { downloadCsv } from './registrarApi';
import { errorMessage, sisPeople, StudentRecord } from './sisPeopleApi';
import { ClassGroup, currentAcademicYear, timetableApi } from './timetableApi';
import {
  AttendanceStatus,
  LeaveRequest,
  LowRow,
  MonthRegister,
  STATUS_LABEL,
  STATUS_SHORT,
  SchoolDay,
  attendanceApi,
  monthCsv,
  studentName,
  todayIso,
} from './attendanceApi';
import { dayText, words } from '../../utils/plainText';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });
}

function dayIso(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, '0')}`;
}

function calendarCells(month: string): Array<number | null> {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const startDow = new Date(y, m - 1, 1).getDay();
  const cells: Array<number | null> = [];
  for (let i = 0; i < startDow; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function dayMarkSummary(data: MonthRegister, iso: string) {
  const idx = data.days.indexOf(iso);
  const roster = data.rows.length;
  if (idx < 0) {
    return { marked: false, present: 0, absent: 0, late: 0, roster, ratio: `0/${roster}` };
  }
  let present = 0;
  let absent = 0;
  let late = 0;
  for (const row of data.rows) {
    const mark = row.marks[idx];
    if (!mark) continue;
    if (mark === 'present') present += 1;
    else if (mark === 'absent') absent += 1;
    else if (mark === 'late') late += 1;
    else if (mark === 'half_day' || mark === 'excused' || mark === 'leave') present += 1;
  }
  const attended = present + late;
  return {
    marked: true,
    present: attended,
    absent,
    late,
    roster,
    ratio: `${attended}/${roster}`,
  };
}

function dayStudentMarks(data: MonthRegister, iso: string) {
  const idx = data.days.indexOf(iso);
  if (idx < 0) {
    return data.rows.map((r) => ({ student: r.student, status: null as AttendanceStatus | null }));
  }
  return data.rows.map((r) => ({ student: r.student, status: r.marks[idx] }));
}

type Tab = 'today' | 'low' | 'month' | 'leave';
const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'low', label: 'Below 75%' },
  { id: 'month', label: 'Month register' },
  { id: 'leave', label: 'Leave' },
];

/** Office view of school attendance: today's registers, low attendance, month registers and leave. */
export function RegistrarAttendance() {
  const [tab, setTab] = useTab<Tab>(['today', 'low', 'month', 'leave'], 'today');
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
              <ul className="mt-2 divide-y divide-gray-100 text-sm dark:divide-gray-800">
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
          <input aria-label="Threshold" type="number" min={1} max={100} className={`${ru.field} mt-1.5 w-28`} value={threshold} onChange={(e) => setThreshold(Number(e.target.value) || 75)} />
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
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  useEffect(() => {
    if (!classId && classes.length) setClassId(classes[0]._id);
  }, [classes, classId]);

  useEffect(() => {
    if (!classId) return;
    setError('');
    setSelectedDay(null);
    attendanceApi
      .month(classId, month)
      .then((r) => setData(r.data))
      .catch((err) => {
        setData(null);
        setError(errorMessage(err, 'Could not load the register'));
      });
  }, [classId, month]);

  const cells = useMemo(() => calendarCells(month), [month]);
  const today = todayIso();
  const selectedMarks = data && selectedDay ? dayStudentMarks(data, selectedDay) : [];
  const selectedSummary = data && selectedDay ? dayMarkSummary(data, selectedDay) : null;
  const selectedLabel = selectedDay
    ? new Date(`${selectedDay}T12:00:00`).toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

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
      </div>
      {!classes.length && <p className={ru.muted}>Set up classes under Timetable first.</p>}
      {error && <div className={ru.alertError}>{error}</div>}

      <div className={ru.card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-50">Monthly Attendance Calendar</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-0.5 dark:border-gray-700 dark:bg-gray-900">
              <button
                type="button"
                className={ru.btnGhost}
                aria-label="Previous month"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[9.5rem] px-2 text-center text-sm font-medium text-gray-800 dark:text-gray-100">
                {monthLabel(month)}
              </span>
              <button
                type="button"
                className={ru.btnGhost}
                aria-label="Next month"
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {data && (
              <button
                type="button"
                className={ru.btnSecondary}
                onClick={() => downloadCsv(`attendance-${data.class.label}-${data.month}.csv`, monthCsv(data))}
              >
                <Download className="mr-1.5 h-4 w-4" />
                Export CSV
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
          {WEEKDAYS.map((d) => (
            <div key={d} className="py-1">
              {d}
            </div>
          ))}
        </div>

        <div className="mt-1 grid grid-cols-7 gap-2" role="grid" aria-label="Month attendance calendar">
          {cells.map((day, i) => {
            if (day == null) {
              return <div key={`empty-${i}`} className="min-h-[5.5rem] rounded-xl border border-transparent" />;
            }
            const iso = dayIso(month, day);
            const summary = data
              ? dayMarkSummary(data, iso)
              : { marked: false, present: 0, roster: 0, ratio: '–', absent: 0, late: 0 };
            const pct = summary.roster ? Math.round((summary.present / summary.roster) * 100) : 0;
            const selected = selectedDay === iso;
            const isToday = iso === today;
            const future = iso > today;
            return (
              <button
                key={iso}
                type="button"
                role="gridcell"
                aria-selected={selected}
                disabled={future}
                onClick={() => setSelectedDay(iso)}
                className={`flex min-h-[5.5rem] flex-col items-stretch rounded-xl border px-2 py-2 text-left transition ${
                  selected
                    ? 'border-blue-400 bg-blue-50 shadow-sm dark:border-blue-500 dark:bg-blue-950/40'
                    : future
                      ? 'cursor-not-allowed border-gray-100 bg-gray-50/60 opacity-60 dark:border-gray-800 dark:bg-gray-900/40'
                      : 'border-gray-200 bg-white hover:border-blue-300 hover:bg-blue-50/50 dark:border-gray-700 dark:bg-gray-900 dark:hover:border-blue-600'
                } ${isToday && !selected ? 'ring-1 ring-blue-300 dark:ring-blue-700' : ''}`}
              >
                <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{day}</span>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                  <div
                    className={`h-full rounded-full transition-all ${
                      !summary.marked
                        ? 'bg-transparent'
                        : pct >= 90
                          ? 'bg-emerald-500'
                          : pct >= 75
                            ? 'bg-blue-500'
                            : 'bg-amber-500'
                    }`}
                    style={{ width: `${summary.marked ? pct : 0}%` }}
                  />
                </div>
                <span className="mt-1.5 text-[11px] text-gray-500 dark:text-gray-400">{summary.ratio}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
          Click a date to see who was present, late, or absent. Ratio is present (incl. late) out of the class roster.
        </p>
      </div>

      {selectedDay && data && (
        <div className={ru.card}>
          <div className={ru.cardHead}>
            <div>
              <h3 className={ru.cardTitle}>{selectedLabel}</h3>
              <p className={ru.muted}>
                {data.class.label}
                {selectedSummary?.marked
                  ? ` · ${selectedSummary.present} present · ${selectedSummary.absent} absent`
                  : ' · No register taken yet'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/class-register" className={ru.btnSecondary}>
                Open register
              </Link>
              <button type="button" className={ru.btnGhost} onClick={() => setSelectedDay(null)}>
                Close
              </button>
            </div>
          </div>

          {!selectedSummary?.marked ? (
            <p className={ru.muted}>Nobody has been marked for this day yet.</p>
          ) : (
            <ul className="mt-1 divide-y divide-gray-100 dark:divide-gray-800">
              {selectedMarks.map(({ student, status }) => (
                <li key={student._id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <Link className={ru.link} to={`/registrar/records/${student._id}`}>
                    {studentName(student)}
                  </Link>
                  {status ? (
                    <span
                      className={
                        status === 'absent'
                          ? ru.pillWarn
                          : status === 'late'
                            ? ru.pill
                            : status === 'present'
                              ? ru.pillOk
                              : ru.pill
                      }
                      title={STATUS_LABEL[status]}
                    >
                      {STATUS_SHORT[status]} · {STATUS_LABEL[status]}
                    </span>
                  ) : (
                    <span className={ru.pillOff}>Not marked</span>
                  )}
                </li>
              ))}
            </ul>
          )}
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
                  <ul className="mt-1 rounded-lg border border-gray-200 bg-white text-sm dark:border-gray-700 dark:bg-gray-900">
                    {found.map((s) => (
                      <li key={s._id}>
                        <button
                          type="button"
                          className="w-full px-3 py-1.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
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
                {dayText(l.fromDate)}
                {l.toDate.slice(0, 10) !== l.fromDate.slice(0, 10) ? ` to ${dayText(l.toDate)}` : ''} · {words(l.type)} · {l.reason}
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
              <span className={l.status === 'approved' ? ru.pillOk : ru.pillOff}>{words(l.status)}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default RegistrarAttendance;
