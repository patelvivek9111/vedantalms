import { localDay } from '../../utils/localDateTime';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTab } from './useTab';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { BellSchedule, ClassCourseStatus, ClassGroup, ClassSubject, DAY_SHORT, Period, Slot, currentAcademicYear, periodRunsOnDay, timetableApi } from './timetableApi';
import { CourseMatch, CoursePicker, courseLabel } from './OfficePickers';

type Tab = 'classes' | 'bells' | 'grid' | 'cover';
type Teacher = { _id: string; name: string };

export function RegistrarTimetable() {
  const [tab, setTab] = useTab<Tab>(['classes', 'bells', 'grid', 'cover'], 'classes');
  const [year, setYear] = useState(currentAcademicYear());
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [error, setError] = useState('');
  const [focusClassId, setFocusClassId] = useState('');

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
      <div className={ru.headerRow}>
        <div>
          <h2 className={ru.title}>Classes and timetable</h2>
          <p className={ru.subtitle}>Sections, subjects and teachers, the school day, the weekly timetable and daily cover.</p>
        </div>
        <label className={ru.label}>
          Academic year
          <input className={`${ru.field} mt-1.5 w-32`} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Academic year" />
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
      {tab === 'classes' && (
        <ClassesTab
          year={year}
          classes={classes}
          teachers={teachers}
          reload={loadClasses}
          onChooseDays={(classId) => {
            setFocusClassId(classId);
            setTab('grid');
          }}
        />
      )}
      {tab === 'bells' && <BellsTab />}
      {tab === 'grid' && <GridTab year={year} classes={classes} focusClassId={focusClassId} />}
      {tab === 'cover' && <CoverTab teachers={teachers} />}
    </div>
  );
}

function ClassesTab({
  year,
  classes,
  teachers,
  reload,
  onChooseDays,
}: {
  year: string;
  classes: ClassGroup[];
  teachers: Teacher[];
  reload: () => Promise<void>;
  onChooseDays: (classId: string) => void;
}) {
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
                <div className="font-medium text-gray-900 dark:text-gray-100">Class {c.label}</div>
                <div className={ru.muted}>
                  {c.studentCount || 0} students{c.room ? ` · Room ${c.room}` : ''}
                  {c.classTeacherName ? ` · Class teacher ${c.classTeacherName}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className={ru.cardAction} onClick={() => setOpenId(openId === c._id ? '' : c._id)}>
                  {openId === c._id ? 'Close' : 'Set up'}
                </button>
                <button
                  type="button"
                  className={ru.btnGhost}
                  onClick={() => {
                    if (!window.confirm(`Delete class ${c.label}? Its subjects and timetable for this class will be removed.`)) return;
                    setError('');
                    setMsg('');
                    void timetableApi
                      .deleteClass(c._id)
                      .then(async (r) => {
                        if (openId === c._id) setOpenId('');
                        setMsg(r.data?.archived ? r.data.message || `Class ${c.label} was archived, so its records are kept` : `Class ${c.label} deleted`);
                        await reload();
                      })
                      .catch((err) => setError(errorMessage(err, 'Could not delete that class')));
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
            {openId === c._id && <ClassSetup cls={c} teachers={teachers} onChanged={reload} onChooseDays={() => onChooseDays(c._id)} />}
          </li>
        ))}
        {!classes.length && <li className={ru.empty}>No classes for {year} yet. Add them above.</li>}
      </ul>
    </div>
  );
}

function ClassSetup({
  cls,
  teachers,
  onChanged,
  onChooseDays,
}: {
  cls: ClassGroup;
  teachers: Teacher[];
  onChanged: () => Promise<void>;
  onChooseDays: () => void;
}) {
  const [subjects, setSubjects] = useState<ClassSubject[]>([]);
  const [status, setStatus] = useState<ClassCourseStatus | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{ subject: string; teacherId: string; periodsPerWeek: string; course: CourseMatch | null }>({
    subject: '',
    teacherId: '',
    periodsPerWeek: '5',
    course: null,
  });

  const load = useCallback(async () => {
    setSubjects((await timetableApi.subjects(cls._id)).data);
    setStatus(await timetableApi.courseStatus(cls._id).then((r) => r.data, () => null));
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
    <select className={`${ru.field} w-full`} aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">No teacher</option>
      {teachers.map((t) => (
        <option key={t._id} value={t._id}>
          {t.name}
        </option>
      ))}
    </select>
  );

  const courseMatch = (s: ClassSubject): CourseMatch | null =>
    s.lmsCourseId
      ? {
          _id: String(s.lmsCourseId),
          title: s.lmsCourseTitle || s.subject,
          catalog: s.lmsCourseCode ? { courseCode: s.lmsCourseCode } : undefined,
        }
      : null;

  return (
    <div className="mt-3 space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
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
      <p className={ru.muted}>
        Add the subject name that should appear on the week grid. Link the teacher’s LMS course (for example Math101) and every student in the class is enrolled in it. Then choose days on the Timetable tab.
      </p>
      {status && status.courses > 0 && status.students > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700 dark:text-gray-300" role="status">
          <span>
            {status.missing === 0 && status.noLogin < status.students && `${status.noLogin ? 'Everyone with a login' : 'Everyone'} in this class is in its courses.`}
            {status.missing > 0 && `${status.missing} ${status.missing === 1 ? 'student is' : 'students are'} missing from this class’s courses.`}
            {status.noLogin > 0 && ` ${status.noLogin} ${status.noLogin === 1 ? 'student has' : 'students have'} no login yet and will be enrolled when they get one.`}
          </span>
          {status.missing > 0 && (
            <button
              type="button"
              className={ru.btnSecondary}
              disabled={enrolling}
              onClick={() => {
                setEnrolling(true);
                void act(() => timetableApi.enrollClass(cls._id)).finally(() => setEnrolling(false));
              }}
            >
              {enrolling ? 'Enrolling…' : 'Enroll them'}
            </button>
          )}
        </div>
      )}
      <div className="space-y-3">
        {subjects.map((s) => {
          const meetings = s.meetings || [];
          const still = Math.max(0, s.periodsPerWeek - meetings.length);
          return (
            <div key={s._id} className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
              <div className="grid gap-2 lg:grid-cols-2">
                <label className={ru.label}>
                  Subject name on timetable
                  <input
                    className={ru.input}
                    aria-label={`${s.subject} name`}
                    defaultValue={s.subject}
                    onBlur={(e) => {
                      const next = e.target.value.trim();
                      if (next && next !== s.subject) void act(() => timetableApi.updateSubject(s._id, { subject: next }));
                    }}
                  />
                </label>
                <label className={ru.label}>
                  Teacher
                  {teacherSelect(s.teacherId, (v) => void act(() => timetableApi.updateSubject(s._id, { teacherId: v || null })), `${s.subject} teacher`)}
                </label>
                <CoursePicker
                  label="LMS course"
                  picked={courseMatch(s)}
                  onPick={(course) => void act(() => timetableApi.updateSubject(s._id, { lmsCourseId: course?._id || null }))}
                />
                <label className={ru.label}>
                  Times a week
                  <input
                    type="number"
                    min={0}
                    className={ru.input}
                    aria-label={`${s.subject} times a week`}
                    defaultValue={s.periodsPerWeek}
                    onBlur={(e) => Number(e.target.value) !== s.periodsPerWeek && void act(() => timetableApi.updateSubject(s._id, { periodsPerWeek: Number(e.target.value) }))}
                  />
                </label>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm text-gray-600 dark:text-gray-300">
                  {meetings.length > 0 && meetings.map((meeting) => `${DAY_SHORT[meeting.day]}${meeting.start ? ` ${meeting.start}–${meeting.end}` : ''}`).join(' · ')}
                  {still > 0 && (
                    <span className="text-amber-700">
                      {meetings.length > 0 ? ' · ' : ''}
                      {still === 1 ? '1 more still needs a day' : `${still} more still need a day`}
                    </span>
                  )}
                  {meetings.length === 0 && still === 0 && <span className="text-gray-400">No meetings</span>}
                </div>
                <div className="flex gap-2">
                  <button type="button" className={ru.btnSecondary} onClick={onChooseDays}>
                    Choose days
                  </button>
                  <button type="button" className={ru.btnGhost} onClick={() => void act(() => timetableApi.deleteSubject(s._id))}>
                    Remove
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <form
        className={`${ru.card} space-y-3`}
        onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await timetableApi.addSubject(cls._id, {
              subject: draft.subject,
              teacherId: draft.teacherId || null,
              periodsPerWeek: Number(draft.periodsPerWeek) || 0,
              lmsCourseId: draft.course?._id || null,
            });
            setDraft({ subject: '', teacherId: '', periodsPerWeek: '5', course: null });
          });
        }}
      >
        <div className="text-sm font-medium text-gray-800 dark:text-gray-100">Add a subject to this class</div>
        <div className="grid gap-2 lg:grid-cols-2">
          <label className={ru.label}>
            Subject name on timetable
            <input
              className={ru.input}
              placeholder="e.g. Math101"
              aria-label="New subject"
              required
              value={draft.subject}
              onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
            />
          </label>
          <label className={ru.label}>
            Teacher
            {teacherSelect(draft.teacherId, (v) => setDraft((d) => ({ ...d, teacherId: v })), 'New subject teacher')}
          </label>
          <CoursePicker
            label="LMS course"
            picked={draft.course}
            onPick={(course) =>
              setDraft((d) => ({
                ...d,
                course,
                subject: d.subject || course?.title || '',
                teacherId: d.teacherId,
              }))
            }
          />
          <label className={ru.label}>
            Times a week
            <input
              type="number"
              min={0}
              className={ru.input}
              aria-label="New subject times a week"
              value={draft.periodsPerWeek}
              onChange={(e) => setDraft((d) => ({ ...d, periodsPerWeek: e.target.value }))}
            />
          </label>
        </div>
        {draft.course && <p className={ru.muted}>Linked to {courseLabel(draft.course)}.</p>}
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

  const periodDayList = (p: Period) => (p.days?.length ? p.days : days);

  const togglePeriodDay = (i: number, day: number, checked: boolean) => {
    setPeriods((list) =>
      list.map((period, j) => {
        if (j !== i) return period;
        const current = periodDayList(period);
        const next = checked ? [...current, day].sort((a, b) => a - b) : current.filter((d) => d !== day);
        if (!next.length) return period;
        if (next.length === days.length && days.every((d) => next.includes(d))) {
          const { days: _omit, ...rest } = period;
          return rest;
        }
        return { ...period, days: next };
      })
    );
  };

  const save = async () => {
    setError('');
    setMsg('');
    try {
      const body = {
        name: schedule?.name || 'School day',
        isDefault: true,
        days,
        periods: periods.map((p, i) => {
          const row: Period = { ...p, index: i };
          const selected = periodDayList(p).filter((d) => days.includes(d));
          if (!selected.length || selected.length === days.length) {
            delete row.days;
          } else {
            row.days = selected;
          }
          return row;
        }),
      };
      const res = await timetableApi.saveBellSchedule(schedule?._id || null, body);
      setSchedule(res.data);
      setPeriods(res.data.periods);
      setDays(res.data.days);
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
      <p className={ru.muted}>School week days first. Then for each period, choose which of those days it runs. Leave every day ticked for a full week, or untick Saturday on later periods for a shorter Saturday.</p>
      <div className="flex flex-wrap gap-3">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <label key={d} className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={days.includes(d)}
              onChange={(e) => {
                const next = e.target.checked ? [...days, d].sort((a, b) => a - b) : days.filter((x) => x !== d);
                setDays(next);
                setPeriods((list) =>
                  list.map((period) => {
                    if (!period.days?.length) return period;
                    const filtered = period.days.filter((day) => next.includes(day));
                    if (!filtered.length || filtered.length === next.length) {
                      const { days: _omit, ...rest } = period;
                      return rest;
                    }
                    return { ...period, days: filtered };
                  })
                );
              }}
            />
            {DAY_SHORT[d]}
          </label>
        ))}
      </div>
      <div className="space-y-3">
        {periods.map((p, i) => (
          <div key={i} className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${ru.field} w-28`} aria-label="Period name" value={p.label || ''} onChange={(e) => setPeriod(i, { label: e.target.value })} />
              <input type="time" className={`${ru.field} w-32`} aria-label="Starts" value={p.start} onChange={(e) => setPeriod(i, { start: e.target.value })} />
              <input type="time" className={`${ru.field} w-32`} aria-label="Ends" value={p.end} onChange={(e) => setPeriod(i, { end: e.target.value })} />
              <label className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={Boolean(p.isBreak)} onChange={(e) => setPeriod(i, { isBreak: e.target.checked })} />
                Break
              </label>
              <button type="button" className={ru.btnGhost} onClick={() => setPeriods((list) => list.filter((_, j) => j !== i))}>
                Remove
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className="text-xs font-medium uppercase tracking-wide text-gray-500">Runs on</span>
              {days.map((d) => (
                <label key={d} className="flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    aria-label={`${p.label || `Period ${i + 1}`} on ${DAY_SHORT[d]}`}
                    checked={periodDayList(p).includes(d)}
                    onChange={(e) => togglePeriodDay(i, d, e.target.checked)}
                  />
                  {DAY_SHORT[d]}
                </label>
              ))}
            </div>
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

function GridTab({ year, classes, focusClassId }: { year: string; classes: ClassGroup[]; focusClassId?: string }) {
  const [classId, setClassId] = useState('');
  const [data, setData] = useState<{ schedule: BellSchedule | null; slots: Slot[] } | null>(null);
  const [subjects, setSubjects] = useState<ClassSubject[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (focusClassId && classes.some((c) => c._id === focusClassId)) setClassId(focusClassId);
    else if (!classId && classes[0]) setClassId(classes[0]._id);
  }, [classes, classId, focusClassId]);

  const load = useCallback(async () => {
    if (!classId) return;
    const [tt, subs] = await Promise.all([timetableApi.timetable(classId), timetableApi.subjects(classId)]);
    setData(tt.data);
    setSubjects(subs.data);
    const next: Record<string, string> = {};
    for (const slot of tt.data.slots) next[`${slot.day}|${slot.periodIndex}`] = slot.classSubjectId;
    setDraft(next);
  }, [classId]);
  useEffect(() => {
    void load().catch((err) => setError(errorMessage(err, 'Could not load the timetable')));
  }, [load]);

  const slotAt = useMemo(() => {
    const map = new Map<string, string>();
    for (const slot of data?.slots || []) map.set(`${slot.day}|${slot.periodIndex}`, slot.classSubjectId);
    return map;
  }, [data]);
  const subjectOf = useMemo(() => new Map(subjects.map((subject) => [subject._id, subject])), [subjects]);

  const changes = useMemo(() => {
    const schedule = data?.schedule;
    if (!schedule) return [];
    const list: { day: number; periodIndex: number; classSubjectId: string }[] = [];
    for (const period of schedule.periods) {
      if (period.isBreak) continue;
      for (const day of schedule.days) {
        if (!periodRunsOnDay(period, day, schedule.days)) continue;
        const key = `${day}|${period.index}`;
        const next = draft[key] || '';
        if (next !== (slotAt.get(key) || '')) list.push({ day, periodIndex: period.index, classSubjectId: next });
      }
    }
    return list;
  }, [data, draft, slotAt]);

  const setCell = (day: number, periodIndex: number, classSubjectId: string) => {
    setSavedMsg('');
    setDraft((current) => ({ ...current, [`${day}|${periodIndex}`]: classSubjectId }));
  };

  const fillWeek = (periodIndex: number, classSubjectId: string) => {
    const schedule = data?.schedule;
    const days = schedule?.days || [];
    const period = schedule?.periods.find((item) => item.index === periodIndex);
    setSavedMsg('');
    setDraft((current) => {
      const next = { ...current };
      for (const day of days) {
        if (!periodRunsOnDay(period, day, days)) continue;
        next[`${day}|${periodIndex}`] = classSubjectId;
      }
      return next;
    });
  };

  const weekValue = (periodIndex: number) => {
    const schedule = data?.schedule;
    const days = schedule?.days || [];
    const period = schedule?.periods.find((item) => item.index === periodIndex);
    const ids = days.filter((day) => periodRunsOnDay(period, day, days)).map((day) => draft[`${day}|${periodIndex}`] || '');
    if (!ids.length) return '';
    return ids.every((id) => id === ids[0]) ? ids[0] : '__mixed__';
  };

  const save = async () => {
    setBusy(true);
    setError('');
    setSavedMsg('');
    try {
      for (const change of changes) {
        if (change.classSubjectId) await timetableApi.setSlot(classId, change);
        else await timetableApi.clearSlot(classId, { day: change.day, periodIndex: change.periodIndex });
      }
      await load();
      setSavedMsg('Saved. This week is what parents, students and teachers see.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save the timetable'));
      await load().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  if (!classes.length) return <p className={ru.muted}>Add classes first.</p>;
  const schedule = data?.schedule;

  return (
    <div className="space-y-4">
      <label className={ru.label}>
        Class
        <select className={`${ru.field} mt-1.5 w-40`} value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class">
          {classes.map((c) => (
            <option key={c._id} value={c._id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <p className={ru.muted}>Pick a subject for one day, or use Whole week to put the same subject on every day of that period. Nothing is stored until you save.</p>
      {savedMsg && <div className={ru.alertOk}>{savedMsg}</div>}
      {error && <div className={ru.alertError}>{error}</div>}
      {!schedule ? (
        <div className={ru.alertInfo}>Set up the bell schedule first.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
          <table className="w-full border-collapse text-sm" aria-label="Weekly timetable">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:bg-gray-800/60">
                <th className="w-36 px-3 py-3">Period</th>
                {schedule.days.map((day) => (
                  <th key={day} className="px-2 py-3">{DAY_SHORT[day]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {schedule.periods.map((period, index) => (
                <tr key={period.index} className="border-b border-gray-100 last:border-0 dark:border-gray-800">
                  <td className="px-3 py-3 align-top">
                    <div className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Period {index + 1}</div>
                    <div className="mt-0.5 font-medium tabular-nums text-gray-800 dark:text-gray-100">{period.start}</div>
                    <div className="text-xs tabular-nums text-gray-400">{period.end}</div>
                    {!period.isBreak && (
                      <label className="mt-2 block text-[11px] font-medium text-gray-500">
                        Whole week
                        <select
                          className={`${ru.select} mt-1`}
                          aria-label={`Whole week for period ${index + 1}`}
                          value={weekValue(period.index)}
                          onChange={(e) => fillWeek(period.index, e.target.value === '__mixed__' ? '' : e.target.value)}
                        >
                          {weekValue(period.index) === '__mixed__' && <option value="__mixed__">Different days</option>}
                          <option value="">Empty</option>
                          {subjects.map((item) => (
                            <option key={item._id} value={item._id}>
                              {item.lmsCourseTitle && item.lmsCourseTitle !== item.subject ? `${item.subject} (${item.lmsCourseTitle})` : item.subject}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </td>
                  {schedule.days.map((day) => {
                    if (period.isBreak) {
                      return <td key={day} className="bg-gray-50 px-2 py-3 text-center text-xs text-gray-400 dark:bg-gray-800/40">{period.label || 'Break'}</td>;
                    }
                    if (!periodRunsOnDay(period, day, schedule.days)) {
                      return <td key={day} className="bg-gray-50 px-2 py-3 text-center text-xs text-gray-400 dark:bg-gray-800/40">Off</td>;
                    }
                    const key = `${day}|${period.index}`;
                    const subjectId = draft[key] || '';
                    const subject = subjectOf.get(subjectId);
                    const dirty = subjectId !== (slotAt.get(key) || '');
                    return (
                      <td key={day} className="px-2 py-3 align-top">
                        <select
                          className={`${ru.field} w-full ${dirty ? 'border-amber-400 bg-amber-50' : ''}`}
                          aria-label={`${DAY_SHORT[day]} period ${index + 1}`}
                          value={subjectId}
                          onChange={(e) => setCell(day, period.index, e.target.value)}
                        >
                          <option value="">Empty</option>
                          {subjects.map((item) => (
                            <option key={item._id} value={item._id}>
                              {item.lmsCourseTitle && item.lmsCourseTitle !== item.subject ? `${item.subject} (${item.lmsCourseTitle})` : item.subject}
                            </option>
                          ))}
                        </select>
                        <div className="mt-1 truncate text-xs text-gray-500">{subject?.teacherName || '\u00a0'}</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {changes.length > 0 && <span className={ru.pillWarn}>{changes.length === 1 ? '1 unsaved change' : `${changes.length} unsaved changes`}</span>}
        <button type="button" className={ru.btnPrimary} disabled={!changes.length || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save timetable'}
        </button>
      </div>
    </div>
  );
}

function CoverTab({ teachers }: { teachers: Teacher[] }) {
  const [date, setDate] = useState(localDay());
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
                className={`${ru.field} w-56`}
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
