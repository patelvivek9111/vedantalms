import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { BellSchedule, ClassGroup, ClassSubject, DAY_SHORT, Period, Slot, currentAcademicYear, timetableApi } from './timetableApi';

type Tab = 'classes' | 'bells' | 'grid' | 'cover';
type Teacher = { _id: string; name: string };

export function RegistrarTimetable() {
  const [tab, setTab] = useState<Tab>('classes');
  const [year, setYear] = useState(currentAcademicYear());
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [error, setError] = useState('');

  const loadClasses = useCallback(async () => {
    try {
      setClasses((await timetableApi.classes(year)).data);
    } catch (err) {
      setError(errorMessage(err, 'Could not load classes'));
    }
  }, [year]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);
  useEffect(() => {
    timetableApi
      .teachers()
      .then((r) => setTeachers(r.data))
      .catch(() => setTeachers([]));
  }, []);

  return (
    <div className={ru.page}>
      <div className={ru.cardHead}>
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-50">Classes and timetable</h2>
          <p className={ru.muted}>Sections, subjects and teachers, the school day, the weekly timetable and daily cover.</p>
        </div>
        <label className={ru.label}>
          Academic year
          <input className={`${ru.input} w-32`} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Academic year" />
        </label>
      </div>
      <div className={ru.tabRow} role="tablist">
        {(
          [
            ['classes', 'Classes and subjects'],
            ['bells', 'Bell schedule'],
            ['grid', 'Timetable'],
            ['cover', 'Cover'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {tab === 'classes' && <ClassesTab year={year} classes={classes} teachers={teachers} reload={loadClasses} />}
      {tab === 'bells' && <BellsTab />}
      {tab === 'grid' && <GridTab year={year} classes={classes} />}
      {tab === 'cover' && <CoverTab teachers={teachers} />}
    </div>
  );
}

function ClassesTab({ year, classes, teachers, reload }: { year: string; classes: ClassGroup[]; teachers: Teacher[]; reload: () => Promise<void> }) {
  const [levels, setLevels] = useState('');
  const [sections, setSections] = useState('A');
  const [openId, setOpenId] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const bulk = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await timetableApi.bulkClasses({
        academicYear: year,
        classLevels: levels.split(',').map((s) => s.trim()).filter(Boolean),
        sections: sections.split(',').map((s) => s.trim()),
      });
      setMsg(`${res.data.created} classes added`);
      setLevels('');
      await reload();
    } catch (err) {
      setError(errorMessage(err, 'Could not add classes'));
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={bulk} className={`${ru.card} flex flex-wrap items-end gap-2`} aria-label="Add classes">
        <label className={`${ru.label} min-w-[200px] flex-1`}>
          Classes
          <input className={ru.input} placeholder="e.g. Nursery, LKG, UKG, 1, 2, 3" value={levels} onChange={(e) => setLevels(e.target.value)} required />
        </label>
        <label className={`${ru.label} w-40`}>
          Sections
          <input className={ru.input} placeholder="A, B" value={sections} onChange={(e) => setSections(e.target.value)} />
        </label>
        <button type="submit" className={ru.btnPrimary}>
          Add classes
        </button>
      </form>
      {msg && <div className={ru.alertOk}>{msg}</div>}
      {error && <div className={ru.alertError}>{error}</div>}
      <ul className={ru.list}>
        {classes.map((c) => (
          <li key={c._id} className={ru.listItem}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium text-slate-900 dark:text-slate-100">Class {c.label}</div>
                <div className={ru.muted}>
                  {c.studentCount || 0} students{c.room ? ` · Room ${c.room}` : ''}
                  {c.classTeacherName ? ` · Class teacher ${c.classTeacherName}` : ''}
                </div>
              </div>
              <button type="button" className={ru.cardAction} onClick={() => setOpenId(openId === c._id ? '' : c._id)}>
                {openId === c._id ? 'Close' : 'Set up'}
              </button>
            </div>
            {openId === c._id && <ClassSetup cls={c} teachers={teachers} onChanged={reload} />}
          </li>
        ))}
        {!classes.length && <li className={ru.empty}>No classes for {year} yet. Add them above.</li>}
      </ul>
    </div>
  );
}

function ClassSetup({ cls, teachers, onChanged }: { cls: ClassGroup; teachers: Teacher[]; onChanged: () => Promise<void> }) {
  const [subjects, setSubjects] = useState<ClassSubject[]>([]);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({ subject: '', teacherId: '', periodsPerWeek: '5' });

  const load = useCallback(async () => {
    setSubjects((await timetableApi.subjects(cls._id)).data);
  }, [cls._id]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };

  const teacherSelect = (value: string | null | undefined, onChange: (v: string) => void, label: string) => (
    <select className={`${ru.select} mt-0`} aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">No teacher</option>
      {teachers.map((t) => (
        <option key={t._id} value={t._id}>
          {t.name}
        </option>
      ))}
    </select>
  );

  return (
    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
      {error && <div className={ru.alertError}>{error}</div>}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={ru.label}>
          Class teacher
          {teacherSelect(cls.classTeacherId, (v) => void act(async () => {
            await timetableApi.updateClass(cls._id, { classTeacherId: v || null });
            await onChanged();
          }), 'Class teacher')}
        </label>
        <label className={ru.label}>
          Room
          <input
            className={ru.input}
            defaultValue={cls.room || ''}
            onBlur={(e) => e.target.value !== (cls.room || '') && void act(async () => {
              await timetableApi.updateClass(cls._id, { room: e.target.value });
              await onChanged();
            })}
          />
        </label>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="py-1">Subject</th>
            <th>Teacher</th>
            <th>Periods a week</th>
            <th>Placed</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {subjects.map((s) => (
            <tr key={s._id} className="border-t border-slate-100 dark:border-slate-800">
              <td className="py-1.5">{s.subject}</td>
              <td>{teacherSelect(s.teacherId, (v) => void act(() => timetableApi.updateSubject(s._id, { teacherId: v || null })), `${s.subject} teacher`)}</td>
              <td>
                <input
                  type="number"
                  min={0}
                  className={`${ru.input} mt-0 w-20`}
                  aria-label={`${s.subject} periods a week`}
                  defaultValue={s.periodsPerWeek}
                  onBlur={(e) => Number(e.target.value) !== s.periodsPerWeek && void act(() => timetableApi.updateSubject(s._id, { periodsPerWeek: Number(e.target.value) }))}
                />
              </td>
              <td className={s.placed < s.periodsPerWeek ? 'text-amber-700' : ''}>
                {s.placed}/{s.periodsPerWeek}
              </td>
              <td className="text-right">
                <button type="button" className={ru.btnGhost} onClick={() => void act(() => timetableApi.deleteSubject(s._id))}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await timetableApi.addSubject(cls._id, { subject: draft.subject, teacherId: draft.teacherId || null, periodsPerWeek: Number(draft.periodsPerWeek) || 0 });
            setDraft({ subject: '', teacherId: '', periodsPerWeek: '5' });
          });
        }}
      >
        <input className={`${ru.input} mt-0 w-44`} placeholder="Subject" aria-label="New subject" required value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} />
        <div className="w-48">{teacherSelect(draft.teacherId, (v) => setDraft((d) => ({ ...d, teacherId: v })), 'New subject teacher')}</div>
        <input
          type="number"
          min={0}
          className={`${ru.input} mt-0 w-24`}
          aria-label="New subject periods a week"
          value={draft.periodsPerWeek}
          onChange={(e) => setDraft((d) => ({ ...d, periodsPerWeek: e.target.value }))}
        />
        <button type="submit" className={ru.btnSecondary}>
          Add subject
        </button>
      </form>
    </div>
  );
}

const DEFAULT_PERIODS: Period[] = [
  { index: 0, label: '1', start: '08:00', end: '08:40' },
  { index: 1, label: '2', start: '08:40', end: '09:20' },
  { index: 2, label: '3', start: '09:20', end: '10:00' },
  { index: 3, label: 'Break', start: '10:00', end: '10:20', isBreak: true },
  { index: 4, label: '4', start: '10:20', end: '11:00' },
  { index: 5, label: '5', start: '11:00', end: '11:40' },
  { index: 6, label: '6', start: '11:40', end: '12:20' },
  { index: 7, label: 'Lunch', start: '12:20', end: '13:00', isBreak: true },
  { index: 8, label: '7', start: '13:00', end: '13:40' },
  { index: 9, label: '8', start: '13:40', end: '14:20' },
];

function BellsTab() {
  const [schedule, setSchedule] = useState<BellSchedule | null>(null);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [periods, setPeriods] = useState<Period[]>(DEFAULT_PERIODS);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    timetableApi.bellSchedules().then((r) => {
      const def = r.data.find((s) => s.isDefault) || r.data[0] || null;
      setSchedule(def);
      if (def) {
        setDays(def.days);
        setPeriods(def.periods);
      }
    });
  }, []);

  const setPeriod = (i: number, patch: Partial<Period>) => setPeriods((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const save = async () => {
    setError('');
    setMsg('');
    try {
      const body = { name: schedule?.name || 'School day', isDefault: true, days, periods: periods.map((p, i) => ({ ...p, index: i })) };
      const res = await timetableApi.saveBellSchedule(schedule?._id || null, body);
      setSchedule(res.data);
      setMsg('Bell schedule saved');
    } catch (err) {
      setError(errorMessage(err, 'Could not save the bell schedule'));
    }
  };

  return (
    <section className={`${ru.card} space-y-3`} aria-label="Bell schedule">
      {!schedule && <div className={ru.alertInfo}>No bell schedule yet. This is a typical school day; change it and save.</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      {error && <div className={ru.alertError}>{error}</div>}
      <div className="flex flex-wrap gap-3">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <label key={d} className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={days.includes(d)} onChange={(e) => setDays((list) => (e.target.checked ? [...list, d].sort() : list.filter((x) => x !== d)))} />
            {DAY_SHORT[d]}
          </label>
        ))}
      </div>
      <div className="space-y-1.5">
        {periods.map((p, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input className={`${ru.input} mt-0 w-24`} aria-label="Period name" value={p.label || ''} onChange={(e) => setPeriod(i, { label: e.target.value })} />
            <input type="time" className={`${ru.input} mt-0 w-32`} aria-label="Starts" value={p.start} onChange={(e) => setPeriod(i, { start: e.target.value })} />
            <input type="time" className={`${ru.input} mt-0 w-32`} aria-label="Ends" value={p.end} onChange={(e) => setPeriod(i, { end: e.target.value })} />
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={Boolean(p.isBreak)} onChange={(e) => setPeriod(i, { isBreak: e.target.checked })} />
              Break
            </label>
            <button type="button" className={ru.btnGhost} onClick={() => setPeriods((list) => list.filter((_, j) => j !== i))}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <div className="flex justify-between">
        <button
          type="button"
          className={ru.btnSecondary}
          onClick={() => setPeriods((l) => [...l, { index: l.length, label: String(l.filter((p) => !p.isBreak).length + 1), start: l[l.length - 1]?.end || '08:00', end: l[l.length - 1]?.end || '08:40' }])}
        >
          Add period
        </button>
        <button type="button" className={ru.btnPrimary} onClick={() => void save()}>
          Save bell schedule
        </button>
      </div>
    </section>
  );
}

function GridTab({ year, classes }: { year: string; classes: ClassGroup[] }) {
  const [classId, setClassId] = useState('');
  const [data, setData] = useState<{ schedule: BellSchedule | null; slots: Slot[] } | null>(null);
  const [subjects, setSubjects] = useState<ClassSubject[]>([]);
  const [error, setError] = useState('');
  const [report, setReport] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!classId && classes[0]) setClassId(classes[0]._id);
  }, [classes, classId]);

  const load = useCallback(async () => {
    if (!classId) return;
    const [tt, subs] = await Promise.all([timetableApi.timetable(classId), timetableApi.subjects(classId)]);
    setData(tt.data);
    setSubjects(subs.data);
  }, [classId]);
  useEffect(() => {
    void load().catch((err) => setError(errorMessage(err, 'Could not load the timetable')));
  }, [load]);

  const slotAt = useMemo(() => {
    const map = new Map<string, Slot>();
    for (const s of data?.slots || []) map.set(`${s.day}|${s.periodIndex}`, s);
    return map;
  }, [data]);

  const setCell = async (day: number, periodIndex: number, classSubjectId: string) => {
    setError('');
    try {
      if (classSubjectId) await timetableApi.setSlot(classId, { day, periodIndex, classSubjectId });
      else await timetableApi.clearSlot(classId, { day, periodIndex });
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not change that period'));
    }
  };

  const generate = async (all: boolean) => {
    setBusy(true);
    setError('');
    setReport('');
    try {
      const res = await timetableApi.generate({ academicYear: year, classGroupIds: all ? undefined : [classId] });
      const missing = res.data.unplaced.map((u) => `${u.classLabel} ${u.subject} (${u.periodsNotPlaced})`).join(', ');
      setReport(`Placed ${res.data.placed} periods across ${res.data.classes} classes.${missing ? ` Could not fit: ${missing}.` : ''}`);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not build the timetable'));
    } finally {
      setBusy(false);
    }
  };

  if (!classes.length) return <p className={ru.muted}>Add classes first.</p>;
  const schedule = data?.schedule;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className={ru.label}>
          Class
          <select className={ru.select} value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class">
            {classes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={ru.btnSecondary} disabled={busy} onClick={() => void generate(false)}>
          Build this class
        </button>
        <button type="button" className={ru.btnPrimary} disabled={busy} onClick={() => void generate(true)}>
          Build all classes
        </button>
      </div>
      <p className={ru.muted}>Building keeps periods you lock and never puts a teacher in two classes at once.</p>
      {report && <div className={ru.alertInfo}>{report}</div>}
      {error && <div className={ru.alertError}>{error}</div>}
      {!schedule ? (
        <div className={ru.alertInfo}>Set up the bell schedule first.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-xs" aria-label="Weekly timetable">
            <thead>
              <tr>
                <th className="p-1 text-left text-slate-500">Period</th>
                {schedule.days.map((d) => (
                  <th key={d} className="p-1 text-left text-slate-500">
                    {DAY_SHORT[d]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {schedule.periods.map((p) => (
                <tr key={p.index} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="whitespace-nowrap p-1 text-slate-600">
                    {p.label || p.index + 1}
                    <div className="text-[10px] text-slate-400">
                      {p.start}–{p.end}
                    </div>
                  </td>
                  {schedule.days.map((d) => {
                    if (p.isBreak) return <td key={d} className="bg-slate-50 p-1 text-center text-slate-400 dark:bg-slate-800/50">{p.label || 'Break'}</td>;
                    const slot = slotAt.get(`${d}|${p.index}`);
                    return (
                      <td key={d} className="p-1 align-top">
                        <select
                          className="w-full rounded border border-slate-200 bg-white px-1 py-1 dark:border-slate-700 dark:bg-slate-900"
                          aria-label={`${DAY_SHORT[d]} period ${p.label || p.index + 1}`}
                          value={slot?.classSubjectId || ''}
                          onChange={(e) => void setCell(d, p.index, e.target.value)}
                        >
                          <option value="">—</option>
                          {subjects.map((s) => (
                            <option key={s._id} value={s._id}>
                              {s.subject}
                            </option>
                          ))}
                        </select>
                        {slot?.teacherName && <div className="mt-0.5 truncate text-[10px] text-slate-500">{slot.teacherName}</div>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CoverTab({ teachers }: { teachers: Teacher[] }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [absent, setAbsent] = useState<string[]>([]);
  const [slots, setSlots] = useState<Awaited<ReturnType<typeof timetableApi.coverNeeded>>['data']['slots']>([]);
  const [free, setFree] = useState<Record<string, { _id: string; name: string; periodsThatDay: number }[]>>({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!absent.length) {
      setSlots([]);
      return;
    }
    const res = await timetableApi.coverNeeded(date, absent);
    setSlots(res.data.slots);
    const byPeriod: typeof free = {};
    for (const p of [...new Set(res.data.slots.map((s) => s.periodIndex))]) byPeriod[p] = (await timetableApi.freeTeachers(date, p)).data;
    setFree(byPeriod);
  }, [date, absent]);
  useEffect(() => {
    void load().catch((err) => setError(errorMessage(err, 'Could not load cover')));
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save cover'));
    }
  };

  return (
    <div className="space-y-3">
      <div className={`${ru.card} space-y-2`}>
        <label className={`${ru.label} w-48`}>
          Date
          <input type="date" className={ru.input} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <div className={ru.label}>Teachers away</div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {teachers.map((t) => (
            <label key={t._id} className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={absent.includes(t._id)} onChange={(e) => setAbsent((l) => (e.target.checked ? [...l, t._id] : l.filter((x) => x !== t._id)))} />
              {t.name}
            </label>
          ))}
        </div>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      <ul className={ru.list} aria-label="Periods needing cover">
        {slots.map((s) => (
          <li key={s._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
            <div>
              <div className="font-medium">
                Period {s.periodIndex + 1} · {s.classLabel} · {s.subject}
              </div>
              <div className={ru.muted}>Usually {s.teacherName}</div>
            </div>
            {s.substitution ? (
              <div className="flex items-center gap-2">
                <span className={ru.pillOk}>Covered by {s.substitution.substituteName}</span>
                <button type="button" className={ru.btnGhost} onClick={() => void act(() => timetableApi.removeSubstitute(s.substitution!._id))}>
                  Undo
                </button>
              </div>
            ) : (
              <select
                className={`${ru.select} mt-0 w-56`}
                aria-label={`Cover for period ${s.periodIndex + 1}`}
                value=""
                onChange={(e) => e.target.value && void act(() => timetableApi.assignSubstitute({ date, timetableSlotId: s._id, substituteTeacherId: e.target.value }))}
              >
                <option value="">Choose a free teacher</option>
                {(free[s.periodIndex] || []).map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.periodsThatDay} periods that day)
                  </option>
                ))}
              </select>
            )}
          </li>
        ))}
        {!slots.length && <li className={ru.empty}>{absent.length ? 'No classes to cover on this day.' : 'Tick the teachers who are away.'}</li>}
      </ul>
    </div>
  );
}

export default RegistrarTimetable;
