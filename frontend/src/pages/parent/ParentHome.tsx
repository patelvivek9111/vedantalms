import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { DayTimetable } from '../../components/timetable/DayTimetable';
import { LeaveRequest, STATUS_LABEL, todayIso } from '../registrar/attendanceApi';
import { NoticeList } from '../registrar/RegistrarCirculars';
import { ParentFees } from './ParentFees';
import { ReportCardView } from '../exams/ReportCardView';
import { DateSheet, ReportCard, fmtDate } from '../registrar/examsApi';
import { ago, mapsLink } from '../registrar/transportApi';
import type { ChildTransport } from '../registrar/transportApi';
import { ChildCampus, MEAL_TEXT, day as dayText, rupees } from '../registrar/campusApi';
import { ACTION_TEXT, CATEGORY_TEXT, OUTCOME_TEXT, when, whenTime } from '../registrar/welfareApi';
import { ParentCourseGrades } from './ParentCourseGrades';
import { CONSENT_TEXT, ChildConduct, Child, ChildAttendance, ChildTimetable, Consent, ParentCourse, Thread, parentApi } from './parentApi';

type Tab = 'notices' | 'fees' | 'results' | 'conduct' | 'bus' | 'campus' | 'attendance' | 'timetable' | 'leave' | 'messages' | 'consent';
const TABS: { id: Tab; label: string }[] = [
  { id: 'notices', label: 'Notices' },
  { id: 'fees', label: 'Fees' },
  { id: 'results', label: 'Report card' },
  { id: 'conduct', label: 'Conduct and health' },
  { id: 'bus', label: 'Bus' },
  { id: 'campus', label: 'Hostel and library' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'timetable', label: 'Timetable' },
  { id: 'leave', label: 'Leave' },
  { id: 'messages', label: 'Messages' },
  { id: 'consent', label: 'Consent' },
];

const STATUS_TONE: Record<string, string> = {
  present: 'bg-emerald-100 text-emerald-800',
  late: 'bg-amber-100 text-amber-900',
  half_day: 'bg-orange-100 text-orange-900',
  absent: 'bg-red-100 text-red-800',
  leave: 'bg-sky-100 text-sky-800',
  excused: 'bg-slate-100 text-slate-700',
};

/** The parent app: one screen with a tab per area, for each linked child. */
export function ParentHome() {
  const { logout } = useAuth();
  const [kids, setKids] = useState<Child[] | null>(null);
  const [name, setName] = useState('');
  const [childId, setChildId] = useState('');
  const [tab, setTab] = useState<Tab>('notices');
  const [error, setError] = useState('');

  useEffect(() => {
    parentApi
      .children()
      .then((r) => {
        setKids(r.data.children);
        setName(r.data.guardian.firstName);
        if (r.data.children.length) setChildId(r.data.children[0]._id);
      })
      .catch((err) => {
        setKids([]);
        setError(errorMessage(err, 'Could not load your children'));
      });
  }, []);

  const child = kids?.find((k) => k._id === childId) || null;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className={ru.title}>{name ? `Hello, ${name}` : 'Parent'}</h1>
          <p className={ru.muted}>Your child’s school day, in one place.</p>
        </div>
        <button className={ru.btnGhost} onClick={() => void logout()}>
          Sign out
        </button>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {kids && kids.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Children">
          {kids.map((k) => (
            <button key={k._id} role="tab" aria-selected={k._id === childId} className={k._id === childId ? ru.tabActive : ru.tab} onClick={() => setChildId(k._id)}>
              {k.firstName}
            </button>
          ))}
        </div>
      )}
      {child && (
        <>
          <div className={ru.card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-lg font-semibold text-slate-900 dark:text-slate-50">{[child.firstName, child.middleName, child.lastName].filter(Boolean).join(' ')}</div>
                <div className={ru.muted}>
                  Class {child.classLabel}
                  {child.rollNumber ? ` · Roll ${child.rollNumber}` : ''} · Adm. {child.admissionNumber}
                </div>
              </div>
              <span className={`rounded-md px-2.5 py-1 text-xs font-medium ${child.todayStatus ? STATUS_TONE[child.todayStatus] : 'bg-slate-100 text-slate-600'}`}>
                Today: {child.todayStatus ? STATUS_LABEL[child.todayStatus] : 'not marked yet'}
              </span>
            </div>
          </div>
          <div className={`${ru.tabRow} overflow-x-auto`} role="tablist" aria-label="Sections">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? ru.tabActive : ru.tab} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'notices' && <NoticeList load={parentApi.notices as never} markRead={parentApi.readNotice} />}
          {tab === 'fees' && <ParentFees id={child._id} childName={child.firstName} />}
          {tab === 'results' && <ResultsTab id={child._id} />}
          {tab === 'conduct' && <ConductTab id={child._id} />}
          {tab === 'bus' && <BusTab id={child._id} />}
          {tab === 'campus' && <CampusTab id={child._id} />}
          {tab === 'attendance' && <AttendanceTab id={child._id} />}
          {tab === 'timetable' && <TimetableTab id={child._id} />}
          {tab === 'leave' && <LeaveTab id={child._id} />}
          {tab === 'messages' && <MessagesTab id={child._id} />}
          {tab === 'consent' && <ConsentTab id={child._id} />}
        </>
      )}
    </div>
  );
}

function useLoad<T>(fn: () => Promise<{ data: T }>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    setError('');
    fn()
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load this')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(reload, [reload]);
  return { data, error, reload, setError };
}

function AttendanceTab({ id }: { id: string }) {
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const { data, error } = useLoad<ChildAttendance>(() => parentApi.attendance(id, month), [id, month]);
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {data && (
        <div className="grid grid-cols-2 gap-3">
          <div className={ru.kpi}>
            <div className={ru.kpiLabel}>This year</div>
            <div className={ru.kpiValue}>{data.overall.percent ?? '–'}%</div>
          </div>
          <div className={ru.kpi}>
            <div className={ru.kpiLabel}>This month</div>
            <div className={ru.kpiValue}>{data.monthSummary.percent ?? '–'}%</div>
          </div>
        </div>
      )}
      <label className={ru.label}>
        Month
        <input aria-label="Month" type="month" className={`${ru.input} max-w-xs`} value={month} max={todayIso().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} />
      </label>
      {data && (
        <ul className={ru.list}>
          {!data.days.length && <li className={ru.empty}>No attendance taken this month yet.</li>}
          {data.days.map((d) => (
            <li key={d.date} className={`${ru.listItem} flex justify-between`}>
              <span>{new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
              <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_TONE[d.status]}`}>{STATUS_LABEL[d.status]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TimetableTab({ id }: { id: string }) {
  const { data, error } = useLoad<ChildTimetable>(() => parentApi.timetable(id), [id]);
  if (error) return <div className={ru.alertError}>{error}</div>;
  if (!data) return null;
  return <DayTimetable schedule={data.schedule} slots={data.slots} />;
}

function LeaveTab({ id }: { id: string }) {
  const { data, error, reload, setError } = useLoad<LeaveRequest[]>(() => parentApi.leave(id), [id]);
  const [form, setForm] = useState({ fromDate: todayIso(), toDate: todayIso(), reason: '', type: 'sick' });
  const [notice, setNotice] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    try {
      await parentApi.requestLeave(id, form);
      setNotice('Sent to the class teacher.');
      setForm({ ...form, reason: '' });
      reload();
    } catch (err) {
      setError(errorMessage(err, 'Could not send the request'));
    }
  };
  const cancel = async (leaveId: string) => {
    try {
      await parentApi.cancelLeave(id, leaveId);
      reload();
    } catch (err) {
      setError(errorMessage(err, 'Could not cancel'));
    }
  };
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {notice && <div className={ru.alertOk}>{notice}</div>}
      <form className={ru.card} onSubmit={submit}>
        <div className={ru.cardTitle}>Ask for leave</div>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <label className={ru.label}>
            From
            <input aria-label="From" type="date" className={ru.input} value={form.fromDate} onChange={(e) => setForm({ ...form, fromDate: e.target.value })} />
          </label>
          <label className={ru.label}>
            To
            <input aria-label="To" type="date" className={ru.input} value={form.toDate} onChange={(e) => setForm({ ...form, toDate: e.target.value })} />
          </label>
          <label className={ru.label}>
            Type
            <select aria-label="Type" className={ru.select} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="sick">Sick</option>
              <option value="family">Family</option>
              <option value="travel">Travel</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className={ru.label}>
            Reason
            <input aria-label="Reason" className={ru.input} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </label>
        </div>
        <div className="mt-3 flex justify-end">
          <button className={ru.btnPrimary} type="submit" disabled={!form.reason.trim()}>
            Send
          </button>
        </div>
      </form>
      <ul className={ru.list}>
        {data && !data.length && <li className={ru.empty}>No leave requests yet.</li>}
        {data?.map((l) => (
          <li key={l._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
            <span>
              {l.fromDate.slice(0, 10)}
              {l.toDate.slice(0, 10) !== l.fromDate.slice(0, 10) ? ` to ${l.toDate.slice(0, 10)}` : ''} · {l.reason}
            </span>
            <span className="flex items-center gap-2">
              <span className={l.status === 'approved' ? ru.pillOk : l.status === 'pending' ? ru.pillWarn : ru.pillOff}>
                {l.status === 'pending' ? 'Waiting' : l.status[0].toUpperCase() + l.status.slice(1)}
              </span>
              {l.status === 'pending' && (
                <button className={ru.btnGhost} onClick={() => cancel(l._id)}>
                  Cancel
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MessagesTab({ id }: { id: string }) {
  const { data, error, reload, setError } = useLoad<Thread[]>(() => parentApi.threads(id), [id]);
  const { data: courses } = useLoad<ParentCourse[]>(() => parentApi.courses(id), [id]);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [subject, setSubject] = useState('');
  const [courseId, setCourseId] = useState('');
  const [composing, setComposing] = useState(false);
  const [sentNote, setSentNote] = useState('');
  const thread = data?.find((t) => t._id === open) || null;
  const course = courses?.find((c) => c.courseId === courseId) || null;

  const openThread = (t: Thread) => {
    setOpen(t._id);
    setDraft('');
    setSentNote('');
    if (t.unread) void parentApi.markRead(id, t._id).catch(() => undefined);
  };
  const send = async () => {
    try {
      if (thread) await parentApi.reply(id, thread._id, draft);
      else {
        if (!courseId) return;
        const r = await parentApi.startThread(id, subject, draft, courseId);
        setOpen(r.data._id);
        setComposing(false);
        setSubject('');
        const to = r.data.teacherEmail || course?.teacherEmail || 'the teacher';
        setSentNote(r.data.emailed ? `Sent to ${to}.` : `Saved for the teacher. Email could not be sent to ${to}.`);
      }
      setDraft('');
      reload();
    } catch (err) {
      setError(errorMessage(err, 'Could not send'));
    }
  };

  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {sentNote && <div className={ru.alertOk}>{sentNote}</div>}
      {!thread && !composing && (
        <>
          <button className={ru.btnPrimary} onClick={() => setComposing(true)}>
            Message a teacher
          </button>
          <ul className={ru.list}>
            {data && !data.length && <li className={ru.empty}>No messages yet.</li>}
            {data?.map((t) => (
              <li key={t._id}>
                <button className={`${ru.listItem} flex w-full justify-between text-left`} onClick={() => openThread(t)}>
                  <span className={t.unread ? 'font-semibold' : ''}>{t.subject}</span>
                  <span className={ru.muted}>{new Date(t.lastMessageAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {(thread || composing) && (
        <div className={ru.card}>
          <button className={ru.cardAction} onClick={() => (setOpen(null), setComposing(false))}>
            ← All messages
          </button>
          {thread ? (
            <>
              <div className={`${ru.cardTitle} mt-2`}>{thread.subject}</div>
              <ul className="mt-2 space-y-2">
                {thread.messages.map((m) => (
                  <li key={m._id} className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.from === 'parent' ? 'ml-auto bg-sky-50 dark:bg-sky-950/40' : 'bg-slate-100 dark:bg-slate-800'}`}>
                    <div className="whitespace-pre-wrap">{m.body}</div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      {m.from === 'parent' ? 'You' : m.authorName || 'Teacher'} · {new Date(m.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="mt-2 space-y-3">
              <label className={ru.label}>
                Course
                <select aria-label="Course" className={ru.select} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                  <option value="">Choose a course</option>
                  {courses?.map((c) => (
                    <option key={c.courseId} value={c.courseId}>
                      {c.code ? `${c.code} · ` : ''}
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>
              {courses && !courses.length && <p className={ru.muted}>This student is not in a course yet.</p>}
              {course && (
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  {course.teacherName || 'Teacher'} · {course.teacherEmail || 'No email on the teacher account'}
                </p>
              )}
              <label className={ru.label}>
                Subject
                <input aria-label="Subject" className={ru.input} value={subject} onChange={(e) => setSubject(e.target.value)} />
              </label>
            </div>
          )}
          {thread?.closed ? (
            <p className={`${ru.muted} mt-3`}>The school closed this conversation. Start a new one if you need to.</p>
          ) : (
            <div className="mt-3 space-y-2">
              <textarea aria-label="Message" className={`${ru.input} min-h-[80px]`} value={draft} onChange={(e) => setDraft(e.target.value)} />
              <div className="flex justify-end">
                <button className={ru.btnPrimary} onClick={send} disabled={!draft.trim() || (!thread && !courseId)}>
                  Send
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ConsentTab({ id }: { id: string }) {
  const { data, error, reload, setError } = useLoad<Consent[]>(() => parentApi.consents(id), [id]);
  const decide = async (purpose: string, decision: string) => {
    try {
      await parentApi.decideConsent(id, purpose, decision);
      reload();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      <p className={ru.muted}>You can change any of these at any time. The school keeps a record of each choice.</p>
      {data?.map((c) => {
        const t = CONSENT_TEXT[c.purpose] || { title: c.purpose, text: '' };
        return (
          <div key={c.purpose} className={ru.card}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className={ru.cardTitle}>{t.title}</div>
                <p className={ru.muted}>{t.text}</p>
              </div>
              <span className={c.decision === 'granted' ? ru.pillOk : c.decision ? ru.pillWarn : ru.pillOff}>
                {c.decision === 'granted' ? 'You agreed' : c.decision === 'refused' ? 'You did not agree' : c.decision === 'withdrawn' ? 'Withdrawn' : 'Not answered'}
              </span>
            </div>
            <div className="mt-3 flex gap-2">
              {c.decision !== 'granted' && (
                <button className={ru.btnSecondary} onClick={() => decide(c.purpose, 'granted')}>
                  I agree
                </button>
              )}
              {c.decision === 'granted' ? (
                <button className={ru.btnDanger} onClick={() => decide(c.purpose, 'withdrawn')}>
                  Withdraw
                </button>
              ) : (
                c.decision !== 'refused' && (
                  <button className={ru.btnGhost} onClick={() => decide(c.purpose, 'refused')}>
                    I do not agree
                  </button>
                )
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default ParentHome;

/** The child's bus: stop and times, crew phones, where the bus is now, and today's boarding. */
export function BusTab({ id }: { id: string }) {
  const [data, setData] = useState<ChildTransport | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stop = false;
    const load = () =>
      parentApi
        .transport(id)
        .then((r) => !stop && setData(r.data))
        .catch((err) => !stop && setError(errorMessage(err, 'Could not load the bus')));
    setData(null);
    load();
    const timer = window.setInterval(load, 30000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [id]);
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-slate-500">Loading…</p>;
  if (!data.seat) return <p className="text-sm text-slate-500">Your child does not use the school bus.</p>;
  const v = data.route.vehicle;
  return (
    <div className="space-y-4">
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>
          {data.route.name} · {v.number}
        </h3>
        {data.stop && (
          <p className="mt-1 text-sm">
            Stop: <strong>{data.stop.name}</strong> · pick-up {data.stop.pickupTime || '–'} · drop {data.stop.dropTime || '–'}
          </p>
        )}
        <p className="mt-1 text-sm text-slate-600">
          {v.driverName && <>Driver {v.driverName} {v.driverPhone && <a className="text-sky-700 underline" href={`tel:${v.driverPhone}`}>{v.driverPhone}</a>} </>}
          {v.attendantName && <>· Attendant {v.attendantName} {v.attendantPhone && <a className="text-sky-700 underline" href={`tel:${v.attendantPhone}`}>{v.attendantPhone}</a>}</>}
        </p>
      </section>
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>Right now</h3>
        {data.trip && data.position?.lat !== null && data.position?.lng !== null && data.position ? (
          <p className="mt-1 text-sm">
            The bus is on its {data.trip.direction === 'pickup' ? 'morning' : 'afternoon'} trip
            {data.distanceMeters !== null ? `, about ${data.distanceMeters < 1000 ? `${data.distanceMeters} m` : `${(data.distanceMeters / 1000).toFixed(1)} km`} from your stop` : ''} (updated {ago(data.position.at)}).{' '}
            <a className="text-sky-700 underline" href={mapsLink(data.position.lat as number, data.position.lng as number)} target="_blank" rel="noreferrer">
              See on map
            </a>
          </p>
        ) : (
          <p className="mt-1 text-sm text-slate-500">{data.trip ? 'The bus has started but its location is not coming through yet.' : 'The bus is not on a trip right now.'}</p>
        )}
        {data.today.length > 0 && (
          <ul className="mt-2 text-sm">
            {data.today.map((e) => (
              <li key={e.at}>
                {new Date(e.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · {e.kind === 'boarded' ? 'Boarded the bus' : e.kind === 'dropped' ? 'Got off the bus' : 'Marked absent on the bus'}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The child's hostel bed, today's mess menu, out-passes and library books. */
export function CampusTab({ id }: { id: string }) {
  const [data, setData] = useState<ChildCampus | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [f, setF] = useState({ from: '', to: '', reason: '', goingWith: '' });
  const load = useCallback(() => {
    parentApi
      .campus(id)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load')));
  }, [id]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-slate-500">Loading…</p>;
  const h = data.hostel;
  const ask = async () => {
    setError('');
    setNotice('');
    try {
      await parentApi.outPass(id, { ...f, from: new Date(f.from).toISOString(), to: new Date(f.to).toISOString() });
      setF({ from: '', to: '', reason: '', goingWith: '' });
      setNotice('Sent to the warden. You will get a notice when they decide.');
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not send the request'));
    }
  };
  return (
    <div className="space-y-4">
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {h ? (
        <section className={`${ru.card} space-y-2`}>
          <h3 className={ru.cardTitle}>
            {h.name} · room {h.room}, bed {h.bed}
          </h3>
          <p className="text-sm text-slate-600">
            Warden {h.wardenName || '–'}{' '}
            {h.wardenPhone && (
              <a className="text-sky-700 underline" href={`tel:${h.wardenPhone}`}>
                {h.wardenPhone}
              </a>
            )}
          </p>
          {h.todayMenu.length > 0 && (
            <div className="text-sm">
              <p className="font-medium">Today in the mess</p>
              <ul>
                {h.todayMenu.map((m) => (
                  <li key={m.meal}>
                    {MEAL_TEXT[m.meal] || m.meal}: {m.items}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <details className={ru.cardMuted}>
            <summary className="cursor-pointer text-sm font-semibold">Ask for an out-pass</summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className={ru.label}>
                Leaving
                <input type="datetime-local" className={ru.input} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
              </label>
              <label className={ru.label}>
                Back by
                <input type="datetime-local" className={ru.input} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
              </label>
              <label className={ru.label}>
                Reason
                <input className={ru.input} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
              </label>
              <label className={ru.label}>
                Going with
                <input className={ru.input} value={f.goingWith} onChange={(e) => setF({ ...f, goingWith: e.target.value })} />
              </label>
            </div>
            <button type="button" className={`${ru.btnPrimary} mt-2`} disabled={!f.from || !f.to || !f.reason.trim()} onClick={ask}>
              Send request
            </button>
          </details>
          {h.leaves.length > 0 && (
            <ul className="text-sm">
              {h.leaves.map((l) => (
                <li key={l._id}>
                  {dayText(l.from)} to {dayText(l.to)} · {l.reason} · <span className="text-slate-500">{l.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <p className="text-sm text-slate-500">Your child does not live in the school hostel.</p>
      )}
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>Library books</h3>
        {data.library.length === 0 ? (
          <p className="mt-1 text-sm text-slate-500">No library books out.</p>
        ) : (
          <ul className="mt-1 text-sm">
            {data.library.map((b) => (
              <li key={b._id}>
                <strong>{b.title}</strong> · {b.returnedAt ? 'returned' : `due ${dayText(b.dueAt)}`}
                {b.fine > 0 && <span className="text-red-700"> · fine {rupees(b.fine)}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** What the school has shared about conduct, and sick-room visits. */
export function ConductTab({ id }: { id: string }) {
  const [data, setData] = useState<ChildConduct | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setData(null);
    parentApi
      .conduct(id)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load conduct and health')));
  }, [id]);
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-4">
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>Conduct</h3>
        {data.incidents.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">Nothing shared by the school.</p>
        ) : (
          <ul className="mt-2 space-y-2 text-sm">
            {data.incidents.map((i) => (
              <li key={i._id}>
                <span className={i.kind === 'merit' ? ru.pillOk : ru.pill}>{i.kind === 'merit' ? 'Well done' : 'Note'}</span> <strong>{CATEGORY_TEXT[i.category] || i.category}</strong> · {when(i.date)}
                <p className="text-slate-700 dark:text-slate-300">{i.description}</p>
                {i.kind === 'concern' && i.action !== 'none' && (
                  <p className="text-xs text-slate-500">
                    School action: {ACTION_TEXT[i.action]}
                    {i.action === 'suspension' && i.suspensionDays ? ` for ${i.suspensionDays} day${i.suspensionDays === 1 ? '' : 's'}` : ''}
                    {i.actionNote ? ` · ${i.actionNote}` : ''}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>Sick-room visits</h3>
        {data.visits.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No visits.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {data.visits.map((v) => (
              <li key={v._id}>
                <strong>{whenTime(v.at)}</strong> · {v.complaint}
                {v.temperatureC ? ` · ${v.temperatureC}°C` : ''} · {OUTCOME_TEXT[v.outcome]}
                {v.treatment ? ` · ${v.treatment}` : ''}
                {v.medicineGiven ? ` · medicine: ${v.medicineGiven}` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Published results and the upcoming date sheet. */
function ResultsTab({ id }: { id: string }) {
  const [card, setCard] = useState<ReportCard | null>(null);
  const [courses, setCourses] = useState<ParentCourse[] | null>(null);
  const [openCourse, setOpenCourse] = useState('');
  const [held, setHeld] = useState('');
  const [sheet, setSheet] = useState<DateSheet>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    setCard(null);
    setCourses(null);
    setOpenCourse('');
    setHeld('');
    parentApi
      .courses(id)
      .then((r) => setCourses(r.data))
      .catch(() => setCourses([]));
    parentApi
      .reportCard(id)
      .then((r) => setCard(r.data))
      .catch((err) => {
        if (err?.response?.data?.code === 'FEE_HOLD') setHeld(errorMessage(err, 'The report card is held by the school office.'));
        else setError(errorMessage(err, 'Could not load the report card'));
      });
    parentApi
      .dateSheet(id)
      .then((r) => setSheet(r.data))
      .catch(() => setSheet([]));
  }, [id]);
  const upcoming = sheet.flatMap((e) => e.papers.map((p) => ({ ...p, exam: e.name }))).filter((p) => String(p.date).slice(0, 10) >= todayIso());
  if (openCourse) {
    return <ParentCourseGrades studentId={id} courseId={openCourse} onBack={() => setOpenCourse('')} />;
  }
  return (
    <div className="space-y-4">
      {upcoming.length > 0 && (
        <section className={ru.card}>
          <h3 className={ru.cardTitle}>Upcoming exams</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {upcoming.map((p, i) => (
              <li key={p._id || i}>
                <strong>{fmtDate(p.date)}</strong> · {p.subject} ({p.exam}){p.start ? ` · ${[p.start, p.end].filter(Boolean).join('–')}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>Courses</h3>
        {courses && !courses.length && <p className={`${ru.muted} mt-2`}>No courses yet.</p>}
        <ul className={`${ru.list} mt-2`}>
          {courses?.map((course) => (
            <li key={course.courseId}>
              <button type="button" className={`${ru.listItem} w-full text-left`} onClick={() => setOpenCourse(course.courseId)}>
                <span className="font-medium">
                  {course.code ? `${course.code} · ` : ''}
                  {course.title}
                </span>
                {course.teacherName && <span className={`${ru.muted} block text-xs`}>{course.teacherName}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {held && <p className={ru.alertError}>{held}</p>}
      {error && <p className={ru.alertError}>{error}</p>}
      {card && (
        <section className={ru.card}>
          {card.rows.length > 0 && (
            <div className="mb-2 flex justify-end print:hidden">
              <button type="button" className={ru.btnSecondary} onClick={() => window.print()}>
                Print
              </button>
            </div>
          )}
          <ReportCardView card={card} />
        </section>
      )}
    </div>
  );
}
