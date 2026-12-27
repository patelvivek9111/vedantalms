import React, { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Plus } from 'lucide-react';
import MobileTopNav from '../../components/common/MobileTopNav';
import { BurgerMenu } from '../../components/layout/BurgerMenu';
import { errorMessage } from '../registrar/sisPeopleApi';
import {
  Access,
  CONCERN_AREA_TEXT,
  Caseload,
  HealthCard,
  HealthVisit,
  MiniStudent,
  NOTE_KIND_TEXT,
  Note,
  OUTCOME_TEXT,
  WelfareStaff,
  classLabel,
  studentName,
  welfareApi,
  when,
  whenTime,
} from '../registrar/welfareApi';
import { ConductTab } from './Conduct';
import { WarningTab } from './EarlyWarning';
import { StudentPicker } from './StudentPicker';
import { WelfareUiProvider, useUi, welfareUi } from './welfareUi';
import '../../styles/msTheme.css';

type Tab = 'incidents' | 'warning' | 'counselling' | 'health' | 'staff';

/**
 * Student welfare desk. The Office opens it inside the office area; teachers open it from
 * their sidebar. Tabs follow what the person may open.
 */
export function Welfare({ standalone = false }: { standalone?: boolean }) {
  const ui = standalone ? welfareUi.teacher : welfareUi.office;
  const [access, setAccess] = useState<Access | null>(null);
  const [tab, setTab] = useState<Tab>('incidents');
  const [reporting, setReporting] = useState(false);
  const [error, setError] = useState('');
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);
  useEffect(() => {
    welfareApi
      .me()
      .then((r) => setAccess(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not open student welfare')));
  }, []);

  const tabs: [Tab, string][] = [
    ['incidents', 'Conduct'],
    ['warning', 'Early warning'],
  ];
  if (access?.counsellor || access?.admin) tabs.push(['counselling', 'Counselling']);
  if (access?.nurse) tabs.push(['health', 'Sick room']);
  if (access?.admin) tabs.push(['staff', 'Staff duties']);

  const body = (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 className={ui.title}>Student welfare</h1>
          <p className={ui.subtitle}>
            {standalone
              ? 'Record concerns and praise, and see which students may need help.'
              : 'Serious concerns, students who may need help, counselling and the sick room.'}
          </p>
        </div>
        {access && (
          <button
            type="button"
            className={`${ui.btnPrimary} w-full gap-2 sm:w-auto`}
            onClick={() => {
              setTab('incidents');
              setReporting(true);
            }}
          >
            <Plus className="h-[18px] w-[18px] shrink-0" aria-hidden />
            Report or praise
          </button>
        )}
      </header>
      {error && (
        <p role="alert" className={ui.alertError}>
          {error}
        </p>
      )}
      {access && (
        <>
          <div role="tablist" className={ui.tabRow}>
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? ui.tabActive : ui.tab} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {tab === 'incidents' && (
            <ConductTab
              access={access}
              standalone={standalone}
              reporting={reporting}
              onReportingChange={setReporting}
              onShowWarnings={() => setTab('warning')}
            />
          )}
          {tab === 'warning' && <WarningTab />}
          {tab === 'counselling' && <CounsellingTab access={access} />}
          {tab === 'health' && <HealthTab />}
          {tab === 'staff' && <StaffTab />}
        </>
      )}
    </>
  );

  return (
    <WelfareUiProvider value={ui}>
      {standalone ? (
        <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink">
          <MobileTopNav title="Student welfare" leftAction="user" onLeftActionClick={() => setShowBurgerMenu(true)} />
          <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />
          <div className="mx-auto w-full max-w-[1440px] space-y-5 px-4 pb-8 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">{body}</div>
        </div>
      ) : (
        <div className={ui.page}>{body}</div>
      )}
    </WelfareUiProvider>
  );
}

// ——— Counselling ———

const blankNote = () => ({ kind: 'session', concern: 'other', notes: '', plan: '', nextDate: '', referredTo: '', safeguarding: false, shareWithAdmin: false, date: format(new Date(), 'yyyy-MM-dd') });

function CounsellingTab({ access }: { access: Access }) {
  const ui = useUi();
  const [load, setLoad] = useState<Caseload | null>(null);
  const [student, setStudent] = useState<MiniStudent | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [form, setForm] = useState<ReturnType<typeof blankNote> | null>(null);
  const [error, setError] = useState('');
  const counsellor = access.counsellor;

  useEffect(() => {
    welfareApi
      .caseload()
      .then((r) => setLoad(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load counselling')));
  }, []);
  const open = async (s: MiniStudent) => {
    setError('');
    setStudent(s);
    setForm(null);
    try {
      setNotes((await welfareApi.notes(s._id)).data.notes);
    } catch (err) {
      setError(errorMessage(err, 'Could not open the notes'));
    }
  };
  const save = async () => {
    if (!student || !form) return;
    setError('');
    try {
      await welfareApi.addNote(student._id, { ...form, nextDate: form.nextDate || null });
      setForm(null);
      setNotes((await welfareApi.notes(student._id)).data.notes);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the note'));
    }
  };

  return (
    <section className={`${ui.card} space-y-3`}>
      <p className={ui.meta}>
        {counsellor
          ? 'Only the school counsellors can read what you write here. The school admin can see that a session took place, and reads a note only if you share it or mark it as a safeguarding concern.'
          : 'You can see that sessions took place. You can read a note only when the counsellor shares it or marks it as a safeguarding concern.'}
      </p>
      {error && <p className={ui.alertError}>{error}</p>}
      {!student ? (
        <>
          <StudentPicker label="Open a student" onPick={open} />
          {load && load.followUps.length > 0 && (
            <div>
              <h3 className={ui.sectionTitle}>Follow-ups due this week</h3>
              <ul className={`${ui.text} space-y-1`}>
                {load.followUps.map((f) => (
                  <li key={f.student._id}>
                    <button type="button" className={ui.cardAction} onClick={() => open(f.student)}>
                      {studentName(f.student)}
                    </button>{' '}
                    · {when(f.nextDate)} · {CONCERN_AREA_TEXT[f.concern]}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {load && load.students.length > 0 && (
            <div>
              <h3 className={ui.sectionTitle}>Seen in the last 90 days</h3>
              <ul className={`${ui.text} space-y-1`}>
                {load.students.map((r) => (
                  <li key={r.student._id}>
                    <button type="button" className={ui.cardAction} onClick={() => open(r.student)}>
                      {studentName(r.student)}
                    </button>{' '}
                    · {r.sessions} session{r.sessions === 1 ? '' : 's'} · last {when(r.lastSeen)}
                    {r.safeguarding && <span className={`ml-1 ${ui.danger}`}>safeguarding</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" className={ui.btnGhost} onClick={() => setStudent(null)}>
              ← Counselling
            </button>
            <h3 className={ui.name}>
              {studentName(student)} · {classLabel(student)}
            </h3>
            {counsellor && !form && (
              <button type="button" className={ui.btnPrimary} onClick={() => setForm(blankNote())}>
                New note
              </button>
            )}
          </div>
          {form && (
            <div className={`${ui.cardMuted} space-y-2`} aria-label="Counselling note">
              <div className="grid gap-2 sm:grid-cols-4">
                <label className={ui.label}>
                  Type
                  <select className={ui.select} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                    {Object.entries(NOTE_KIND_TEXT).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={ui.label}>
                  Area
                  <select className={ui.select} value={form.concern} onChange={(e) => setForm({ ...form, concern: e.target.value })}>
                    {Object.entries(CONCERN_AREA_TEXT).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={ui.label}>
                  Date
                  <input type="date" className={ui.input} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                </label>
                <label className={ui.label}>
                  Next meeting
                  <input type="date" className={ui.input} value={form.nextDate} onChange={(e) => setForm({ ...form, nextDate: e.target.value })} />
                </label>
              </div>
              <label className={ui.label}>
                Notes *
                <textarea className={ui.textarea} rows={4} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </label>
              <label className={ui.label}>
                Plan
                <textarea className={ui.textarea} rows={2} value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} />
              </label>
              <label className={ui.label}>
                Referred to
                <input className={ui.input} value={form.referredTo} onChange={(e) => setForm({ ...form, referredTo: e.target.value })} placeholder="e.g. child psychologist" />
              </label>
              <label className={ui.check}>
                <input type="checkbox" checked={form.shareWithAdmin} onChange={(e) => setForm({ ...form, shareWithAdmin: e.target.checked })} /> Let the school admin read this note
              </label>
              <label className={`${ui.check} ${ui.danger}`}>
                <input type="checkbox" checked={form.safeguarding} onChange={(e) => setForm({ ...form, safeguarding: e.target.checked })} /> Safeguarding concern (the school admin is told at once)
              </label>
              <div className="flex gap-2">
                <button type="button" className={ui.btnPrimary} disabled={!form.notes.trim()} onClick={save}>
                  Save note
                </button>
                <button type="button" className={ui.btnGhost} onClick={() => setForm(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {notes.length === 0 ? (
            <p className={ui.muted}>No counselling notes yet.</p>
          ) : (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n._id} className={ui.cardMuted}>
                  <p className={ui.meta}>
                    {when(n.date)} · {NOTE_KIND_TEXT[n.kind]} · {CONCERN_AREA_TEXT[n.concern]} · {n.counsellorName}
                    {n.safeguarding && <span className={`ml-1 ${ui.danger}`}>safeguarding</span>}
                    {n.nextDate ? ` · next ${when(n.nextDate)}` : ''}
                  </p>
                  {n.readable ? (
                    <>
                      <p className={`mt-1 whitespace-pre-wrap ${ui.text}`}>{n.notes}</p>
                      {n.plan && <p className={`mt-1 ${ui.text}`}>Plan: {n.plan}</p>}
                      {n.referredTo && <p className={ui.text}>Referred to: {n.referredTo}</p>}
                    </>
                  ) : (
                    <p className={`mt-1 ${ui.meta}`}>Private to the counsellor.</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

// ——— Sick room ———

const blankVisit = () => ({ complaint: '', temperatureC: '', treatment: '', medicineGiven: '', outcome: 'back_to_class', notifyParent: false });

function HealthTab() {
  const ui = useUi();
  const [visits, setVisits] = useState<HealthVisit[]>([]);
  const [card, setCard] = useState<HealthCard | null>(null);
  const [form, setForm] = useState(blankVisit());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    welfareApi
      .visits()
      .then((r) => setVisits(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load visits')));
  }, []);
  useEffect(load, [load]);
  const open = async (s: MiniStudent) => {
    setError('');
    setNotice('');
    try {
      setCard((await welfareApi.healthCard(s._id)).data);
      setForm(blankVisit());
    } catch (err) {
      setError(errorMessage(err, 'Could not open the health card'));
    }
  };
  const save = async () => {
    if (!card) return;
    setError('');
    try {
      const r = await welfareApi.recordVisit({ ...form, studentId: card.student._id });
      setNotice(`Visit saved${r.data.parentNotifiedAt ? '. Parents have been told in the app' : ''}.`);
      setCard(null);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the visit'));
    }
  };
  const m = card?.student.medical;
  return (
    <section className={`${ui.card} space-y-3`}>
      {error && <p className={ui.alertError}>{error}</p>}
      {notice && <p className={ui.alertOk}>{notice}</p>}
      {!card ? (
        <StudentPicker label="Student in the sick room" onPick={open} />
      ) : (
        <div className="space-y-3" aria-label="Health card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className={ui.name}>
              {studentName(card.student)} · {classLabel(card.student)}
              {card.student.bloodGroup ? ` · blood group ${card.student.bloodGroup}` : ''}
            </h3>
            <button type="button" className={ui.btnGhost} onClick={() => setCard(null)}>
              Cancel
            </button>
          </div>
          {(m?.allergies || m?.conditions || m?.emergencyNotes) && (
            <div className={ui.alertError}>
              {m?.allergies && <p>Allergies: {m.allergies}</p>}
              {m?.conditions && <p>Conditions: {m.conditions}</p>}
              {m?.emergencyNotes && <p>Emergency: {m.emergencyNotes}</p>}
            </div>
          )}
          <p className={ui.text}>
            {card.guardians.map((g) => (
              <span key={g.name + g.phone} className="mr-3">
                {g.name} ({g.relationship}) {g.phone && <a className={ui.link} href={`tel:${g.phone}`}>{g.phone}</a>}
              </span>
            ))}
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={ui.label}>
              Complaint *
              <input className={ui.input} value={form.complaint} onChange={(e) => setForm({ ...form, complaint: e.target.value })} />
            </label>
            <label className={ui.label}>
              Temperature (°C)
              <input className={ui.input} inputMode="decimal" value={form.temperatureC} onChange={(e) => setForm({ ...form, temperatureC: e.target.value })} />
            </label>
            <label className={ui.label}>
              Outcome
              <select className={ui.select} value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })}>
                {Object.entries(OUTCOME_TEXT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className={ui.label}>
              Treatment
              <input className={ui.input} value={form.treatment} onChange={(e) => setForm({ ...form, treatment: e.target.value })} />
            </label>
            <label className={ui.label}>
              Medicine given
              <input className={ui.input} value={form.medicineGiven} onChange={(e) => setForm({ ...form, medicineGiven: e.target.value })} />
            </label>
          </div>
          <label className={ui.check}>
            <input type="checkbox" checked={form.notifyParent || ['sent_home', 'hospital'].includes(form.outcome)} disabled={['sent_home', 'hospital'].includes(form.outcome)} onChange={(e) => setForm({ ...form, notifyParent: e.target.checked })} /> Tell parents in the app
          </label>
          <button type="button" className={ui.btnPrimary} disabled={!form.complaint.trim()} onClick={save}>
            Save visit
          </button>
        </div>
      )}
      <h3 className={ui.sectionTitle}>Last 30 days</h3>
      {visits.length === 0 ? (
        <p className={ui.muted}>No visits.</p>
      ) : (
        <table className="w-full">
          <thead>
            <tr className={ui.tableHead}>
              <th>When</th>
              <th>Student</th>
              <th>Complaint</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {visits.map((v) => (
              <tr key={v._id} className={ui.tableRow}>
                <td>{whenTime(v.at)}</td>
                <td>
                  {studentName(v.student)} {classLabel(v.student)}
                </td>
                <td>
                  {v.complaint}
                  {v.temperatureC ? ` · ${v.temperatureC}°C` : ''}
                </td>
                <td>{OUTCOME_TEXT[v.outcome]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ——— Counsellors and nurses (school admin) ———

function StaffTab() {
  const ui = useUi();
  const [data, setData] = useState<WelfareStaff | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    welfareApi
      .staff()
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load staff')));
  }, []);
  if (!data) return error ? <p className={ui.alertError}>{error}</p> : <p className={ui.muted}>Loading…</p>;
  type Key = 'counsellorIds' | 'nurseIds' | 'librarianIds' | 'wardenIds';
  const list = (key: Key) => data[key] || [];
  const toggle = (key: Key, id: string) => setData({ ...data, [key]: list(key).includes(id) ? list(key).filter((x) => x !== id) : [...list(key), id] });
  const DUTIES: [Key, string][] = [
    ['counsellorIds', 'Counsellor'],
    ['nurseIds', 'Nurse'],
    ['librarianIds', 'Librarian'],
    ['wardenIds', 'Warden'],
  ];
  const save = async () => {
    setError('');
    try {
      setData((await welfareApi.saveStaff({ counsellorIds: list('counsellorIds'), nurseIds: list('nurseIds'), librarianIds: list('librarianIds'), wardenIds: list('wardenIds') })).data);
      setNotice('Saved.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <section className={`${ui.card} space-y-3`}>
      <p className={ui.muted}>Counsellors can read and write counselling notes. Nurses can record sick-room visits and see students’ allergies. Librarians run the library desk and wardens run the hostel desk. Office staff can always do all of these except read counselling notes.</p>
      {error && <p className={ui.alertError}>{error}</p>}
      {notice && <p className={ui.alertOk}>{notice}</p>}
      <table className="w-full">
        <thead>
          <tr className={ui.tableHead}>
            <th>Staff</th>
            {DUTIES.map(([k, label]) => (
              <th key={k}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.staff.map((s) => (
            <tr key={s._id} className={ui.tableRow}>
              <td>
                {s.name} <span className={ui.meta}>{s.email}</span>
              </td>
              {DUTIES.map(([k, label]) => (
                <td key={k}>
                  <input type="checkbox" aria-label={`${label}: ${s.name}`} checked={list(k).includes(s._id)} onChange={() => toggle(k, s._id)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className={ui.btnPrimary} onClick={save}>
        Save
      </button>
    </section>
  );
}

export default Welfare;
