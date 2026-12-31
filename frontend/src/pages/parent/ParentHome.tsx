import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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
import BaseModal from '../../components/common/BaseModal';
import { AttachmentCount, AttachmentList } from '../welfare/Attachments';
import { ParentCourseGrades } from './ParentCourseGrades';
import { CONSENT_TEXT, ChildConduct, ConductReport, Child, ChildAttendance, ChildTimetable, Consent, ParentCourse, Thread, parentApi } from './parentApi';
import '../../styles/msTheme.css';
import { dayText as dateText, words } from '../../utils/plainText';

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

const sectionTab = (on: boolean) =>
  on
    ? `${ru.tabActive} shrink-0 lg:w-full lg:rounded-md lg:border-b-0 lg:bg-ms-sunk lg:text-left`
    : `${ru.tab} shrink-0 lg:w-full lg:rounded-md lg:border-b-0 lg:text-left lg:hover:bg-ms-sunk`;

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
    <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page text-ms-ink">
    <div className="mx-auto w-full max-w-[1440px] space-y-4 px-4 py-5 sm:space-y-6 sm:px-6 sm:py-6 lg:px-10 lg:py-8">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 max-w-[68ch]">
          <h1 className="ms-display text-[32px] leading-none text-ms-ink sm:text-[44px]">{name ? `Hello, ${name}` : 'Parent'}</h1>
          <p className="mt-2 text-[16px] text-ms-muted sm:text-[17px]">Your child’s school day, in one place.</p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Link to="/help" className={ru.btnSecondary}>
            Help
          </Link>
          <button className={ru.btnSecondary} onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </header>
      {error && <div className={ru.alertError}>{error}</div>}
      {!kids && !error && <p className={ru.muted}>Loading your children…</p>}
      {kids && kids.length > 1 && (
        <div className="flex gap-1 overflow-x-auto border-b border-ms-line" role="tablist" aria-label="Children">
          {kids.map((k) => (
            <button key={k._id} role="tab" aria-selected={k._id === childId} className={`${k._id === childId ? ru.tabActive : ru.tab} shrink-0`} onClick={() => setChildId(k._id)}>
              {k.firstName}
              {k.toAcknowledge ? ` (${k.toAcknowledge} to read)` : ''}
            </button>
          ))}
        </div>
      )}
      {child && (
        <>
          <section className="flex flex-col gap-2 border-b border-ms-line pb-4 sm:flex-row sm:items-end sm:justify-between sm:gap-4 sm:pb-5">
            <div className="min-w-0">
              <h2 className="text-[20px] font-semibold text-ms-ink sm:text-[22px]">{[child.firstName, child.middleName, child.lastName].filter(Boolean).join(' ')}</h2>
              <p className={`mt-1 ${ru.muted}`}>
                Class {child.classLabel}
                {child.rollNumber ? ` · Roll ${child.rollNumber}` : ''} · Adm. {child.admissionNumber}
              </p>
            </div>
            <p className="text-[16px] font-medium text-ms-ink">
              Today: {child.todayStatus ? STATUS_LABEL[child.todayStatus] : 'not marked yet'}
            </p>
          </section>
          {!!child.toAcknowledge && tab !== 'conduct' && (
            <div className={`${ru.alertInfo} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
              <span>
                {child.toAcknowledge === 1 ? '1 report from school needs' : `${child.toAcknowledge} reports from school need`} your acknowledgement.
              </span>
              <button type="button" className={`${ru.btnPrimary} w-full sm:w-auto`} onClick={() => setTab('conduct')}>
                Read now
              </button>
            </div>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-6">
            <label className={`${ru.label} lg:hidden`}>
              Section
              <select
                aria-label="Section"
                className={`${ru.select} min-h-[44px]`}
                value={tab}
                onChange={(e) => setTab(e.target.value as Tab)}
              >
                {TABS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <div
              className="hidden gap-1 overflow-x-auto border-b border-ms-line lg:sticky lg:top-6 lg:flex lg:flex-col lg:gap-0.5 lg:overflow-visible lg:border-b-0 lg:border-r lg:pr-4"
              role="tablist"
              aria-label="Sections"
            >
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} className={sectionTab(tab === t.id)} onClick={() => setTab(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>
            <div className="min-w-0">
              {tab === 'notices' && <NoticeList load={parentApi.notices as never} markRead={parentApi.readNotice} />}
              {tab === 'fees' && <ParentFees id={child._id} childName={child.firstName} />}
              {tab === 'results' && <ResultsTab id={child._id} />}
              {tab === 'conduct' && (
                <ConductTab
                  id={child._id}
                  onAcknowledged={() =>
                    setKids((all) => all?.map((k) => (k._id === child._id ? { ...k, toAcknowledge: Math.max(0, (k.toAcknowledge ?? 0) - 1) } : k)) ?? null)
                  }
                />
              )}
              {tab === 'bus' && <BusTab id={child._id} />}
              {tab === 'campus' && <CampusTab id={child._id} />}
              {tab === 'attendance' && <AttendanceTab id={child._id} />}
              {tab === 'timetable' && <TimetableTab id={child._id} />}
              {tab === 'leave' && <LeaveTab id={child._id} />}
              {tab === 'messages' && <MessagesTab id={child._id} />}
              {tab === 'consent' && <ConsentTab id={child._id} />}
            </div>
          </div>
        </>
      )}
    </div>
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
    <div className="space-y-5">
      {error && <div className={ru.alertError}>{error}</div>}
      {data && (
        <div className="grid grid-cols-2 divide-x divide-ms-line overflow-hidden rounded-lg border border-ms-line">
          <div className="px-4 py-4 sm:px-5">
            <div className={ru.kpiLabel}>This year</div>
            <div className={ru.kpiValue}>{data.overall.percent ?? '–'}%</div>
          </div>
          <div className="px-4 py-4 sm:px-5">
            <div className={ru.kpiLabel}>This month</div>
            <div className={ru.kpiValue}>{data.monthSummary.percent ?? '–'}%</div>
          </div>
        </div>
      )}
      <label className={`${ru.label} max-w-xs`}>
        Month
        <input aria-label="Month" type="month" className={ru.input} value={month} max={todayIso().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} />
      </label>
      {data && (
        <ul className={ru.list}>
          {!data.days.length && <li className={ru.empty}>No attendance taken this month yet.</li>}
          {data.days.map((d) => (
            <li key={d.date} className={`${ru.listItem} flex justify-between gap-4`}>
              <span>{new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
              <span className="text-[16px] font-medium text-ms-ink">{STATUS_LABEL[d.status]}</span>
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
    <div className="space-y-5">
      {error && <div className={ru.alertError}>{error}</div>}
      {notice && <div className={ru.alertOk}>{notice}</div>}
      <form className="max-w-3xl space-y-4" onSubmit={submit}>
        <h3 className={ru.cardTitle}>Ask for leave</h3>
        <div className="grid gap-3 sm:grid-cols-2">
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
            <select aria-label="Type" className={`${ru.select} min-h-[44px]`} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="sick">Sick</option>
              <option value="family">Family</option>
              <option value="travel">Travel</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className={ru.label}>
            Reason
            <input aria-label="Reason" className={`${ru.input} min-h-[44px]`} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </label>
        </div>
        <div className="flex justify-end">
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
              {dateText(l.fromDate)}
              {l.toDate.slice(0, 10) !== l.fromDate.slice(0, 10) ? ` to ${dateText(l.toDate)}` : ''} · {l.reason}
            </span>
            <span className="flex items-center gap-3">
              <span className="text-[16px] font-medium text-ms-ink">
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
    <div className="space-y-5">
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
                <button className={`${ru.listItem} flex w-full justify-between gap-4 text-left hover:bg-ms-sunk`} onClick={() => openThread(t)}>
                  <span className={t.unread ? 'font-semibold' : ''}>{t.subject}</span>
                  <span className={ru.muted}>{new Date(t.lastMessageAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {(thread || composing) && (
        <div className="space-y-4">
          <button className={ru.cardAction} onClick={() => (setOpen(null), setComposing(false))}>
            ← All messages
          </button>
          {thread ? (
            <>
              <h3 className={ru.cardTitle}>{thread.subject}</h3>
              <ul className="space-y-3">
                {thread.messages.map((m) => (
                  <li key={m._id} className={`max-w-[min(100%,42rem)] rounded-lg px-4 py-3 text-[16px] leading-relaxed ${m.from === 'parent' ? 'ml-auto bg-ms-sunk' : 'border border-ms-line bg-ms-page'}`}>
                    <div className="whitespace-pre-wrap">{m.body}</div>
                    <div className="mt-1 text-[15px] text-ms-muted">
                      {m.from === 'parent' ? 'You' : m.authorName || 'Teacher'} · {new Date(m.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="max-w-3xl space-y-3">
              <label className={ru.label}>
                Course
                <select aria-label="Course" className={`${ru.select} min-h-[44px]`} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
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
                <p className="text-[16px] text-ms-ink">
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
            <p className={ru.muted}>The school closed this conversation. Start a new one if you need to.</p>
          ) : (
            <div className="max-w-3xl space-y-3">
              <textarea aria-label="Message" className={ru.textarea} value={draft} onChange={(e) => setDraft(e.target.value)} />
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
    <div className="space-y-5">
      {error && <div className={ru.alertError}>{error}</div>}
      <p className={ru.muted}>You can change any of these at any time. The school keeps a record of each choice.</p>
      <div className="divide-y divide-ms-line overflow-hidden rounded-lg border border-ms-line">
        {data?.map((c) => {
          const t = CONSENT_TEXT[c.purpose] || { title: c.purpose, text: '' };
          return (
            <div key={c.purpose} className="space-y-3 px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-[62ch]">
                  <div className={ru.cardTitle}>{t.title}</div>
                  <p className={`mt-1 ${ru.muted}`}>{t.text}</p>
                </div>
                <p className="text-[16px] font-medium text-ms-ink">
                  {c.decision === 'granted' ? 'You agreed' : c.decision === 'refused' ? 'You did not agree' : c.decision === 'withdrawn' ? 'Withdrawn' : 'Not answered'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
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
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className={ru.muted}>Loading…</p>;
  if (!data.seat) return <p className={ru.muted}>Your child does not use the school bus.</p>;
  const v = data.route.vehicle;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-2">
        <h3 className={ru.cardTitle}>
          {data.route.name} · {v.number}
        </h3>
        {data.stop && (
          <p className="text-[16px] text-ms-ink">
            Stop: <strong>{data.stop.name}</strong> · pick-up {data.stop.pickupTime || '–'} · drop {data.stop.dropTime || '–'}
          </p>
        )}
        <p className={ru.muted}>
          {v.driverName && <>Driver {v.driverName} {v.driverPhone && <a className={ru.link} href={`tel:${v.driverPhone}`}>{v.driverPhone}</a>} </>}
          {v.attendantName && <>· Attendant {v.attendantName} {v.attendantPhone && <a className={ru.link} href={`tel:${v.attendantPhone}`}>{v.attendantPhone}</a>}</>}
        </p>
      </section>
      <section className="space-y-2">
        <h3 className={ru.cardTitle}>Right now</h3>
        {data.trip && data.position?.lat !== null && data.position?.lng !== null && data.position ? (
          <p className="text-[16px] text-ms-ink">
            The bus is on its {data.trip.direction === 'pickup' ? 'morning' : 'afternoon'} trip
            {data.distanceMeters !== null ? `, about ${data.distanceMeters < 1000 ? `${data.distanceMeters} m` : `${(data.distanceMeters / 1000).toFixed(1)} km`} from your stop` : ''} (updated {ago(data.position.at)}).{' '}
            <a className={ru.link} href={mapsLink(data.position.lat as number, data.position.lng as number)} target="_blank" rel="noreferrer">
              See on map
            </a>
          </p>
        ) : (
          <p className={ru.muted}>{data.trip ? 'The bus has started but its location is not coming through yet.' : 'The bus is not on a trip right now.'}</p>
        )}
        {data.today.length > 0 && (
          <ul className="text-[16px] text-ms-ink">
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
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className={ru.muted}>Loading…</p>;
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
    <div className="space-y-6">
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        {h ? (
          <section className="space-y-3">
            <h3 className={ru.cardTitle}>
              {h.name} · room {h.room}, bed {h.bed}
            </h3>
            <p className={ru.muted}>
              Warden {h.wardenName || '–'}{' '}
              {h.wardenPhone && (
                <a className={ru.link} href={`tel:${h.wardenPhone}`}>
                  {h.wardenPhone}
                </a>
              )}
            </p>
            {h.todayMenu.length > 0 && (
              <div className="text-[16px] text-ms-ink">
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
            <details className="rounded-lg bg-ms-sunk p-4">
              <summary className="cursor-pointer text-[16px] font-semibold text-ms-ink">Ask for an out-pass</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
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
              <button type="button" className={`${ru.btnPrimary} mt-3`} disabled={!f.from || !f.to || !f.reason.trim()} onClick={ask}>
                Send request
              </button>
            </details>
            {h.leaves.length > 0 && (
              <ul className="text-[16px] text-ms-ink">
                {h.leaves.map((l) => (
                  <li key={l._id}>
                    {dayText(l.from)} to {dayText(l.to)} · {l.reason} · <span className="text-ms-muted">{words(l.status)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <p className={ru.muted}>Your child does not live in the school hostel.</p>
        )}
        <section>
          <h3 className={ru.cardTitle}>Library books</h3>
          {data.library.length === 0 ? (
            <p className={`mt-2 ${ru.muted}`}>No library books out.</p>
          ) : (
            <ul className="mt-2 text-[16px] text-ms-ink">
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
    </div>
  );
}

const schoolAction = (i: ConductReport) => {
  if (i.kind === 'merit' || i.action === 'none') return '';
  const days = i.action === 'suspension' && i.suspensionDays ? ` for ${i.suspensionDays} day${i.suspensionDays === 1 ? '' : 's'}` : '';
  return `${ACTION_TEXT[i.action] || i.action}${days}`;
};

/** One report in full. The parent acknowledges it here, after reading it. */
function ReportDialog({
  report: i,
  open,
  filePath,
  sending,
  error,
  onAcknowledge,
  onClose,
}: {
  report?: ConductReport;
  open: boolean;
  filePath: (incidentId: string, fileId: string) => string;
  sending: boolean;
  error: string;
  onAcknowledge: (incidentId: string) => Promise<void>;
  onClose: () => void;
}) {
  if (!i) return null;
  return (
    <BaseModal isOpen={open} onClose={onClose} title={CATEGORY_TEXT[i.category] || i.category} size="xl" ariaLabelledBy="conduct-report-title" enableSwipeToDismiss={false}>
      <div className="space-y-5">
        <p className="flex flex-wrap items-center gap-2 text-[16px] text-ms-muted">
          <span className="font-medium text-ms-ink">{i.kind === 'merit' ? 'Well done' : 'Note'}</span>
          {when(i.date)}
        </p>
        <p className="whitespace-pre-line break-words text-[17px] leading-relaxed text-ms-ink">{i.description}</p>
        <AttachmentList files={i.attachments} pathFor={(file) => filePath(i._id, file.fileAssetId)} />
        {schoolAction(i) && (
          <div className="rounded-lg bg-ms-sunk p-4 text-[16px] text-ms-ink">
            School action: {schoolAction(i)}
            {i.actionNote && <p className="mt-1 whitespace-pre-line break-words">{i.actionNote}</p>}
          </div>
        )}
        {error && (
          <p role="alert" className={ru.alertError}>
            {error}
          </p>
        )}
        {i.acknowledgedAt ? (
          <p role="status" className={ru.muted}>
            Acknowledged on {when(i.acknowledgedAt)}
            {i.kind === 'concern' && i.status === 'open' ? '. The school will finish this and close it.' : ''}
          </p>
        ) : (
          <button type="button" className={`${ru.btnPrimary} w-full sm:w-auto`} disabled={sending} onClick={() => void onAcknowledge(i._id)}>
            {sending ? 'Saving…' : 'I have read this'}
          </button>
        )}
      </div>
    </BaseModal>
  );
}

/** What the school has shared about conduct, and sick-room visits. */
export function ConductTab({ id, onAcknowledged }: { id: string; onAcknowledged?: () => void }) {
  const [data, setData] = useState<ChildConduct | null>(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState('');
  const [viewing, setViewing] = useState<{ id: string; open: boolean }>({ id: '', open: false });
  const acknowledge = async (incidentId: string) => {
    setError('');
    setSending(incidentId);
    try {
      const { data: saved } = await parentApi.acknowledge(id, incidentId);
      setData((old) => old && { ...old, incidents: old.incidents.map((i) => (i._id === incidentId ? { ...i, status: saved.status, acknowledgedAt: saved.acknowledgedAt } : i)) });
      onAcknowledged?.();
    } catch (err) {
      setError(errorMessage(err, 'Could not save that. Please try again.'));
    } finally {
      setSending('');
    }
  };
  useEffect(() => {
    setData(null);
    parentApi
      .conduct(id)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load conduct and health')));
  }, [id]);
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className={ru.muted}>Loading…</p>;
  return (
    <div className="space-y-8">
      <section>
        <h3 className={ru.cardTitle}>Conduct</h3>
        {data.incidents.length === 0 ? (
          <p className={`mt-2 ${ru.muted}`}>Nothing shared by the school.</p>
        ) : (
          <ul className={`${ru.list} mt-3`}>
            {data.incidents.map((i) => (
              <li key={i._id} className="relative px-4 py-4 transition-colors hover:bg-ms-sunk">
                <div className="flex flex-wrap items-center gap-2 text-[16px]">
                  <span className="font-medium text-ms-ink">{i.kind === 'merit' ? 'Well done' : 'Note'}</span>
                  {/* The button covers the whole row, so a tap anywhere opens the report. */}
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    className="!min-h-0 !min-w-0 !p-0 text-left font-semibold text-ms-ink after:absolute after:inset-0"
                    onClick={() => {
                      setError('');
                      setViewing({ id: i._id, open: true });
                    }}
                  >
                    {CATEGORY_TEXT[i.category] || i.category}
                  </button>
                  <span className="text-ms-muted">{when(i.date)}</span>
                </div>
                <p className="mt-1.5 line-clamp-2 break-words text-[16px] text-ms-ink">{i.description}</p>
                {schoolAction(i) && <p className="mt-1 text-[15px] text-ms-muted">School action: {schoolAction(i)}</p>}
                <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-ms-muted">
                  {i.acknowledgedAt ? <span>Acknowledged on {when(i.acknowledgedAt)}</span> : <span className="font-medium text-ms-ink">Open to read and acknowledge</span>}
                  <AttachmentCount files={i.attachments} />
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ReportDialog
        report={data.incidents.find((i) => i._id === viewing.id)}
        open={viewing.open}
        filePath={(incidentId, fileId) => parentApi.conductFilePath(id, incidentId, fileId)}
        sending={Boolean(sending)}
        error={error}
        onAcknowledge={acknowledge}
        onClose={() => setViewing((now) => ({ ...now, open: false }))}
      />
      <section>
        <h3 className={ru.cardTitle}>Sick-room visits</h3>
        {data.visits.length === 0 ? (
          <p className={`mt-2 ${ru.muted}`}>No visits.</p>
        ) : (
          <ul className="mt-2 space-y-2 text-[16px] text-ms-ink">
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
    <div className="space-y-8">
      {upcoming.length > 0 && (
        <section>
          <h3 className={ru.cardTitle}>Upcoming exams</h3>
          <ul className="mt-2 space-y-1 text-[16px] text-ms-ink">
            {upcoming.map((p, i) => (
              <li key={p._id || i}>
                <strong>{fmtDate(p.date)}</strong> · {p.subject} ({p.exam}){p.start ? ` · ${[p.start, p.end].filter(Boolean).join('–')}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 className={ru.cardTitle}>Courses</h3>
        {courses && !courses.length && <p className={`${ru.muted} mt-2`}>No courses yet.</p>}
        <ul className={`${ru.list} mt-2`}>
          {courses?.map((course) => (
            <li key={course.courseId}>
              <button type="button" className={`${ru.listItem} w-full text-left hover:bg-ms-sunk`} onClick={() => setOpenCourse(course.courseId)}>
                <span className="font-medium">
                  {course.code ? `${course.code} · ` : ''}
                  {course.title}
                </span>
                {course.teacherName && <span className={`${ru.muted} block`}>{course.teacherName}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {held && <p className={ru.alertError}>{held}</p>}
      {error && <p className={ru.alertError}>{error}</p>}
      {card && (
        <section>
          {card.rows.length > 0 && (
            <div className="mb-3 flex justify-end print:hidden">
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
