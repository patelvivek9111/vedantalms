import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ru } from './registrar/registrarUi';
import { dayLabel } from '../utils/localDateTime';
import { errorMessage } from './registrar/sisPeopleApi';
import {
  AttendanceStatus,
  LeaveRequest,
  MyClass,
  Register,
  STATUSES,
  STATUS_LABEL,
  attendanceApi,
  studentName,
  todayIso,
} from './registrar/attendanceApi';
import { dayText } from '../utils/plainText';

const TONE: Record<AttendanceStatus, string> = {
  present: 'bg-emerald-600 text-white border-emerald-600',
  absent: 'bg-red-600 text-white border-red-600',
  late: 'bg-amber-500 text-white border-amber-500',
  half_day: 'bg-orange-500 text-white border-orange-500',
  leave: 'bg-sky-600 text-white border-sky-600',
  excused: 'bg-slate-600 text-white border-slate-600',
};

/** Teachers (and the Office) take the daily class register here. */
export function TakeAttendance() {
  const [classes, setClasses] = useState<MyClass[] | null>(null);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [period, setPeriod] = useState(-1);
  const [register, setRegister] = useState<Register | null>(null);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [leave, setLeave] = useState<LeaveRequest[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    attendanceApi
      .myClasses()
      .then((r) => {
        setClasses(r.data);
        if (r.data.length) setClassId(r.data[0]._id);
      })
      .catch((err) => setError(errorMessage(err, 'Could not load your classes')));
    attendanceApi
      .leave({ status: 'pending' })
      .then((r) => setLeave(r.data))
      .catch(() => setLeave([]));
  }, []);

  const chosen = classes?.find((c) => c._id === classId);
  const wholeDay = chosen?.wholeDay !== false;
  /** Periods this person may take for the chosen class and day; schools without a bell schedule get a plain list. */
  const periods = useMemo(() => {
    const day = new Date(`${date}T00:00:00`).getDay() || 7;
    if (!chosen?.periods?.length && wholeDay) return Array.from({ length: 10 }, (_, i) => ({ index: i, label: `Period ${i + 1}` }));
    return (chosen?.periods || []).filter((p) => !p.days || p.days.includes(day));
  }, [chosen, wholeDay, date]);
  const allowed = (period === -1 && wholeDay) || periods.some((p) => p.index === period);

  useEffect(() => {
    if (chosen && !allowed && (wholeDay || periods.length)) setPeriod(wholeDay ? -1 : periods[0].index);
  }, [chosen, allowed, wholeDay, periods]);

  const load = useCallback(() => {
    if (!classId) return;
    if (!allowed) {
      setRegister(null);
      return;
    }
    setError('');
    setNotice('');
    attendanceApi
      .register(classId, date, period)
      .then((r) => {
        setRegister(r.data);
        const m: Record<string, AttendanceStatus> = {};
        for (const s of r.data.students) if (s.status) m[s._id] = s.status;
        setMarks(m);
      })
      .catch((err) => {
        setRegister(null);
        setError(errorMessage(err, 'Could not load the register'));
      });
  }, [classId, date, period, allowed]);

  useEffect(load, [load]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<AttendanceStatus, number>;
    Object.values(marks).forEach((s) => (c[s] += 1));
    return c;
  }, [marks]);

  const unmarked = (register?.students.length || 0) - Object.keys(marks).length;

  const markAllPresent = () => {
    const m = { ...marks };
    for (const s of register?.students || []) if (!m[s._id]) m[s._id] = 'present';
    setMarks(m);
  };

  const save = async () => {
    if (!register) return;
    setSaving(true);
    setError('');
    try {
      const entries = Object.entries(marks).map(([studentId, status]) => ({ studentId, status }));
      const r = await attendanceApi.save(register.class._id, { date, period, entries });
      const d = r.data;
      setNotice(
        `Saved ${d.saved} students: ${d.counts.present} present, ${d.counts.absent} absent.` +
          (d.parentsAlerted ? ` ${d.parentsAlerted} parent${d.parentsAlerted === 1 ? '' : 's'} told about the absence.` : '') +
          (d.notMarked ? ` ${d.notMarked} still not marked.` : '')
      );
      setClasses((cs) => cs?.map((c) => (c._id === register.class._id && date === todayIso() && period === -1 ? { ...c, markedToday: true } : c)) || cs);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the register'));
    } finally {
      setSaving(false);
    }
  };

  const decide = async (id: string, status: 'approved' | 'rejected') => {
    try {
      await attendanceApi.decideLeave(id, status);
      setLeave((l) => l.filter((x) => x._id !== id));
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update the leave request'));
    }
  };

  return (
    <div className="ms-theme ms-app mx-auto max-w-4xl space-y-4 px-4 py-6 text-ms-ink">
      <h1 className={ru.title}>Class register</h1>
      {error && <div className={ru.alertError}>{error}</div>}
      {notice && <div className={ru.alertOk}>{notice}</div>}

      {classes && !classes.length && (
        <div className={ru.cardMuted}>
          <p className={ru.muted}>You are not the class teacher of any class yet. The Office sets class teachers under Timetable.</p>
        </div>
      )}

      {classes && classes.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <label className={ru.label}>
            Class
            <select aria-label="Class" className={ru.select} value={classId} onChange={(e) => setClassId(e.target.value)}>
              {classes.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.label}
                  {c.isClassTeacher ? ' (my class)' : ''}
                  {c.markedToday ? ' ✓' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className={ru.label}>
            Date
            <input aria-label="Date" type="date" className={ru.input} value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className={ru.label}>
            Register
            <select aria-label="Register" className={ru.select} value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
              {wholeDay && <option value={-1}>Whole day</option>}
              {!wholeDay && !periods.length && <option value={period}>None today</option>}
              {periods.map((p) => (
                <option key={p.index} value={p.index}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {chosen && !wholeDay && !periods.length && (
        <div className={ru.cardMuted}>
          <p className={ru.muted}>You don’t teach {chosen.label} on this day. Its class teacher takes the register for the whole day.</p>
        </div>
      )}

      {leave.length > 0 && (
        <div className={ru.card}>
          <div className={ru.cardTitle}>Leave requests waiting for you</div>
          <ul className="mt-2 space-y-2 text-sm">
            {leave.map((l) => (
              <li key={l._id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{studentName(l.student)}</strong> {dayText(l.fromDate)}
                  {l.toDate.slice(0, 10) !== l.fromDate.slice(0, 10) ? ` to ${dayText(l.toDate)}` : ''}: {l.reason}
                </span>
                <span className="flex gap-2">
                  <button className={ru.btnSecondary} onClick={() => decide(l._id, 'approved')}>
                    Approve
                  </button>
                  <button className={ru.btnDanger} onClick={() => decide(l._id, 'rejected')}>
                    Reject
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {register && (
        <div className={ru.card}>
          <div className={ru.cardHead}>
            <div>
              <div className={ru.cardTitle}>
                {register.class.label}, {dayLabel(date)}
                {period >= 0 ? `, ${periods.find((p) => p.index === period)?.label || `Period ${period + 1}`}` : ''}
              </div>
              <div className={ru.muted}>
                {register.marked ? 'Already taken. Saving again records a correction.' : 'Not taken yet.'} {counts.present} present, {counts.absent} absent
                {unmarked > 0 ? `, ${unmarked} not marked` : ''}.
              </div>
            </div>
            <button className={ru.btnSecondary} onClick={markAllPresent} disabled={!register.students.length}>
              Mark the rest present
            </button>
          </div>
          {!register.students.length && <p className={ru.muted}>No enrolled students are in this class.</p>}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {register.students.map((s) => (
              <li key={s._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="mr-2 text-xs text-slate-400">{s.rollNumber || '–'}</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{studentName(s)}</span>
                  {s.onLeave && <span className={`${ru.pill} ml-2`}>On leave</span>}
                </div>
                <div className="flex flex-wrap gap-1" role="group" aria-label={`Status for ${studentName(s)}`}>
                  {STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      aria-pressed={marks[s._id] === st}
                      onClick={() => setMarks((m) => ({ ...m, [s._id]: st }))}
                      className={`rounded-md border px-2 py-1 text-xs font-medium ${marks[s._id] === st ? TONE[st] : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}
                    >
                      {STATUS_LABEL[st]}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {register.students.length > 0 && (
            <div className="mt-4 flex justify-end">
              <button className={ru.btnPrimary} onClick={save} disabled={saving || !Object.keys(marks).length}>
                {saving ? 'Saving…' : 'Save register'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default TakeAttendance;
