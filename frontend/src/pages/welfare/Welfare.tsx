import React, { useCallback, useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import {
  ACTION_TEXT,
  Access,
  CATEGORY_TEXT,
  CONCERN_AREA_TEXT,
  CONCERN_CATEGORIES,
  Caseload,
  HealthCard,
  HealthVisit,
  Incident,
  MERIT_CATEGORIES,
  MiniStudent,
  NOTE_KIND_TEXT,
  Note,
  OUTCOME_TEXT,
  SEVERITY_TEXT,
  WarningRow,
  WelfareStaff,
  classLabel,
  studentName,
  welfareApi,
  when,
  whenTime,
} from '../registrar/welfareApi';

type Tab = 'incidents' | 'warning' | 'counselling' | 'health' | 'staff';

/**
 * Student welfare desk. The Office opens it inside the office area; teachers open it from
 * their sidebar. Tabs follow what the person may open.
 */
export function Welfare({ standalone = false }: { standalone?: boolean }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [tab, setTab] = useState<Tab>('incidents');
  const [error, setError] = useState('');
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
      <div>
        <h2 className={ru.title}>Student welfare</h2>
        <p className={ru.subtitle}>Conduct and merits, students who may need help, counselling and the sick room.</p>
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {access && (
        <>
          <div role="tablist" className="flex flex-wrap gap-1">
            {tabs.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {tab === 'incidents' && <IncidentsTab access={access} />}
          {tab === 'warning' && <WarningTab />}
          {tab === 'counselling' && <CounsellingTab access={access} />}
          {tab === 'health' && <HealthTab />}
          {tab === 'staff' && <StaffTab />}
        </>
      )}
    </>
  );
  if (standalone)
    return (
      <div className={ru.shell}>
        <div className={ru.container}>{body}</div>
      </div>
    );
  return <div className={ru.page}>{body}</div>;
}

// ——— Student picker ———

export function StudentPicker({ label = 'Find a student', onPick }: { label?: string; onPick: (s: MiniStudent) => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<MiniStudent[]>([]);
  const [searched, setSearched] = useState(false);
  const search = async () => {
    if (q.trim().length < 2) return;
    const r = await welfareApi.findStudents(q.trim());
    setList(r.data);
    setSearched(true);
  };
  return (
    <div className="space-y-1">
      <div className="flex items-end gap-2">
        <label className={`${ru.label} flex-1`}>
          {label}
          <input className={ru.input} value={q} placeholder="Name or admission number" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), search())} />
        </label>
        <button type="button" className={ru.btnSecondary} onClick={search}>
          Search
        </button>
      </div>
      {list.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {list.map((s) => (
            <li key={s._id}>
              <button
                type="button"
                className={ru.btnGhost}
                onClick={() => {
                  onPick(s);
                  setList([]);
                  setQ('');
                  setSearched(false);
                }}
              >
                {studentName(s)} · {s.admissionNumber} · {classLabel(s)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {searched && !list.length && <p className="text-xs text-slate-500">No student found.</p>}
    </div>
  );
}

// ——— Conduct ———

const blankReport = () => ({ kind: 'concern' as 'concern' | 'merit', category: 'misconduct', severity: 'minor', date: new Date().toISOString().slice(0, 10), place: '', description: '' });

function IncidentsTab({ access }: { access: Access }) {
  const [list, setList] = useState<Incident[]>([]);
  const [status, setStatus] = useState('open');
  const [form, setForm] = useState<ReturnType<typeof blankReport> | null>(null);
  const [picked, setPicked] = useState<MiniStudent[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    welfareApi
      .incidents({ status: status || undefined })
      .then((r) => setList(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load conduct records')));
  }, [status]);
  useEffect(load, [load]);

  const submit = async () => {
    if (!form) return;
    setError('');
    try {
      await welfareApi.report({ ...form, studentIds: picked.map((s) => s._id) });
      setNotice(form.kind === 'merit' ? 'Merit recorded.' : 'Incident reported.');
      setForm(null);
      setPicked([]);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };

  if (form) {
    const cats = form.kind === 'merit' ? MERIT_CATEGORIES : CONCERN_CATEGORIES;
    return (
      <section className={`${ru.card} space-y-3`} aria-label="Report form">
        {error && <p className={ru.alertError}>{error}</p>}
        <div role="radiogroup" aria-label="Kind" className="flex gap-2">
          {(['concern', 'merit'] as const).map((k) => (
            <label key={k} className="flex items-center gap-1 text-sm">
              <input type="radio" name="kind" checked={form.kind === k} onChange={() => setForm({ ...form, kind: k, category: k === 'merit' ? 'helping' : 'misconduct' })} />
              {k === 'merit' ? 'Merit (something good)' : 'Concern'}
            </label>
          ))}
        </div>
        <StudentPicker label="Add a student" onPick={(s) => setPicked((p) => (p.some((x) => x._id === s._id) ? p : [...p, s]))} />
        {picked.length > 0 && (
          <ul className="flex flex-wrap gap-1" aria-label="Students in this report">
            {picked.map((s) => (
              <li key={s._id} className={ru.pill}>
                {studentName(s)}{' '}
                <button type="button" aria-label={`Remove ${studentName(s)}`} onClick={() => setPicked((p) => p.filter((x) => x._id !== s._id))}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <label className={ru.label}>
            What happened
            <select className={ru.select} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {Object.entries(cats).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {form.kind === 'concern' && (
            <label className={ru.label}>
              How serious
              <select className={ru.select} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
                {Object.entries(SEVERITY_TEXT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={ru.label}>
            Date
            <input type="date" className={ru.input} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </label>
          <label className={ru.label}>
            Where
            <input className={ru.input} value={form.place} onChange={(e) => setForm({ ...form, place: e.target.value })} placeholder="Classroom, bus, canteen…" />
          </label>
        </div>
        <label className={ru.label}>
          Details *
          <textarea className={ru.textarea} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <div className="flex gap-2">
          <button type="button" className={ru.btnPrimary} disabled={!picked.length || !form.description.trim()} onClick={submit}>
            Save
          </button>
          <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
            Cancel
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label className={ru.label}>
          Show
          <select className={ru.select} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">Open</option>
            <option value="resolved">Closed</option>
            <option value="">All</option>
          </select>
        </label>
        <button type="button" className={ru.btnPrimary} onClick={() => { setNotice(''); setForm(blankReport()); }}>
          Report or praise
        </button>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing here.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {list.map((i) => (
            <IncidentRow key={i._id} incident={i} access={access} onChange={load} onError={setError} />
          ))}
        </ul>
      )}
    </section>
  );
}

function IncidentRow({ incident: i, access, onChange, onError }: { incident: Incident; access: Access; onChange: () => void; onError: (m: string) => void }) {
  const [action, setAction] = useState(i.action);
  const [note, setNote] = useState(i.actionNote || '');
  const [days, setDays] = useState(String(i.suspensionDays || 0));
  const save = async (extra: Record<string, unknown> = {}) => {
    onError('');
    try {
      const body: Record<string, unknown> = { action, actionNote: note, ...extra };
      if (action === 'suspension') body.suspensionDays = Number(days) || 0;
      await welfareApi.updateIncident(i._id, body);
      onChange();
    } catch (err) {
      onError(errorMessage(err, 'Could not update'));
    }
  };
  const merit = i.kind === 'merit';
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p>
          <span className={merit ? ru.pillOk : i.severity === 'serious' ? 'rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800' : ru.pill}>
            {merit ? 'Merit' : SEVERITY_TEXT[i.severity]}
          </span>{' '}
          <strong>{CATEGORY_TEXT[i.category] || i.category}</strong> · {i.students.map((s) => `${studentName(s)} (${classLabel(s)})`).join(', ')}
        </p>
        <span className="text-xs text-slate-500">
          {when(i.date)} · by {i.reportedByName}
          {i.place ? ` · ${i.place}` : ''}
        </span>
      </div>
      <p className="mt-1 text-slate-700 dark:text-slate-300">{i.description}</p>
      <p className="mt-1 text-xs text-slate-500">
        {ACTION_TEXT[i.action]}
        {i.action === 'suspension' && i.suspensionDays ? ` for ${i.suspensionDays} day${i.suspensionDays === 1 ? '' : 's'}` : ''}
        {i.actionNote ? ` · ${i.actionNote}` : ''} · {i.status === 'open' ? 'Open' : `Closed${i.resolvedByName ? ` by ${i.resolvedByName}` : ''}`}
        {i.shareWithParent ? ' · shared with parents' : ''}
      </p>
      {access.office && !merit && i.status === 'open' && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className={ru.label}>
            Action
            <select aria-label={`Action for ${i._id}`} className={ru.select} value={action} onChange={(e) => setAction(e.target.value)}>
              {Object.entries(ACTION_TEXT)
                .filter(([k]) => k !== 'suspension' || access.admin || i.action === 'suspension')
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
          {action === 'suspension' && (
            <label className={ru.label}>
              Days
              <input aria-label="Suspension days" className={`${ru.input} w-20`} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
            </label>
          )}
          <label className={`${ru.label} min-w-[12rem] flex-1`}>
            Note
            <input className={ru.input} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="button" className={ru.btnSecondary} onClick={() => save()}>
            Save
          </button>
          <button type="button" className={ru.btnPrimary} onClick={() => save({ status: 'resolved' })}>
            Close
          </button>
        </div>
      )}
      {access.office && !i.shareWithParent && (
        <button type="button" className={`${ru.cardAction} mt-1`} onClick={() => save({ shareWithParent: true })}>
          Share with parents
        </button>
      )}
    </li>
  );
}

// ——— Early warning ———

function WarningTab() {
  const [rows, setRows] = useState<WarningRow[] | null>(null);
  const [days, setDays] = useState(30);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null);
    welfareApi
      .earlyWarning({ days })
      .then((r) => setRows(r.data.rows))
      .catch((err) => setError(errorMessage(err, 'Could not load early warning')));
  }, [days]);
  const shown = (rows || []).filter((r) => !filter || classLabel(r.student).toLowerCase().includes(filter.toLowerCase()) || studentName(r.student).toLowerCase().includes(filter.toLowerCase()));
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className={ru.label}>
          Looking back
          <select className={ru.select} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[30, 60, 90].map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
        </label>
        <label className={ru.label}>
          Class or name
          <input className={ru.input} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="e.g. 9-A" />
        </label>
      </div>
      <p className="text-xs text-slate-500">Built from attendance, exam marks, online assignments and LMS sign-ins, and conduct concerns. It is a prompt to check in, not a judgement.</p>
      {rows === null ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-slate-500">No students flagged.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {shown.map((r) => (
            <li key={r.student._id} className="py-2 text-sm">
              <p>
                <span className={r.level === 'high' ? 'rounded bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800' : 'rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900'}>
                  {r.level === 'high' ? 'Needs attention' : 'Keep an eye'}
                </span>{' '}
                <strong>{studentName(r.student)}</strong> · {r.student.admissionNumber} · {classLabel(r.student)}
              </p>
              <ul className="ml-4 list-disc text-slate-600 dark:text-slate-300">
                {r.flags.map((f) => (
                  <li key={f.code}>{f.text}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ——— Counselling ———

const blankNote = () => ({ kind: 'session', concern: 'other', notes: '', plan: '', nextDate: '', referredTo: '', safeguarding: false, shareWithAdmin: false, date: new Date().toISOString().slice(0, 10) });

function CounsellingTab({ access }: { access: Access }) {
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
    <section className={`${ru.card} space-y-3`}>
      <p className="text-xs text-slate-500">
        {counsellor
          ? 'Only the school counsellors can read what you write here. The school admin can see that a session took place, and reads a note only if you share it or mark it as a safeguarding concern.'
          : 'You can see that sessions took place. You can read a note only when the counsellor shares it or marks it as a safeguarding concern.'}
      </p>
      {error && <p className={ru.alertError}>{error}</p>}
      {!student ? (
        <>
          <StudentPicker label="Open a student" onPick={open} />
          {load && load.followUps.length > 0 && (
            <div>
              <h3 className={ru.sectionTitle}>Follow-ups due this week</h3>
              <ul className="text-sm">
                {load.followUps.map((f) => (
                  <li key={f.student._id}>
                    <button type="button" className={ru.cardAction} onClick={() => open(f.student)}>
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
              <h3 className={ru.sectionTitle}>Seen in the last 90 days</h3>
              <ul className="text-sm">
                {load.students.map((r) => (
                  <li key={r.student._id}>
                    <button type="button" className={ru.cardAction} onClick={() => open(r.student)}>
                      {studentName(r.student)}
                    </button>{' '}
                    · {r.sessions} session{r.sessions === 1 ? '' : 's'} · last {when(r.lastSeen)}
                    {r.safeguarding && <span className="ml-1 font-semibold text-red-700">safeguarding</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <button type="button" className={ru.btnGhost} onClick={() => setStudent(null)}>
              ← Counselling
            </button>
            <h3 className="font-semibold">
              {studentName(student)} · {classLabel(student)}
            </h3>
            {counsellor && !form && (
              <button type="button" className={ru.btnPrimary} onClick={() => setForm(blankNote())}>
                New note
              </button>
            )}
          </div>
          {form && (
            <div className={`${ru.cardMuted} space-y-2`} aria-label="Counselling note">
              <div className="grid gap-2 sm:grid-cols-4">
                <label className={ru.label}>
                  Type
                  <select className={ru.select} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                    {Object.entries(NOTE_KIND_TEXT).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={ru.label}>
                  Area
                  <select className={ru.select} value={form.concern} onChange={(e) => setForm({ ...form, concern: e.target.value })}>
                    {Object.entries(CONCERN_AREA_TEXT).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={ru.label}>
                  Date
                  <input type="date" className={ru.input} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                </label>
                <label className={ru.label}>
                  Next meeting
                  <input type="date" className={ru.input} value={form.nextDate} onChange={(e) => setForm({ ...form, nextDate: e.target.value })} />
                </label>
              </div>
              <label className={ru.label}>
                Notes *
                <textarea className={ru.textarea} rows={4} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </label>
              <label className={ru.label}>
                Plan
                <textarea className={ru.textarea} rows={2} value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} />
              </label>
              <label className={ru.label}>
                Referred to
                <input className={ru.input} value={form.referredTo} onChange={(e) => setForm({ ...form, referredTo: e.target.value })} placeholder="e.g. child psychologist" />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.shareWithAdmin} onChange={(e) => setForm({ ...form, shareWithAdmin: e.target.checked })} /> Let the school admin read this note
              </label>
              <label className="flex items-center gap-2 text-sm font-semibold text-red-800">
                <input type="checkbox" checked={form.safeguarding} onChange={(e) => setForm({ ...form, safeguarding: e.target.checked })} /> Safeguarding concern (the school admin is told at once)
              </label>
              <div className="flex gap-2">
                <button type="button" className={ru.btnPrimary} disabled={!form.notes.trim()} onClick={save}>
                  Save note
                </button>
                <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {notes.length === 0 ? (
            <p className="text-sm text-slate-500">No counselling notes yet.</p>
          ) : (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n._id} className={ru.cardMuted}>
                  <p className="text-xs text-slate-500">
                    {when(n.date)} · {NOTE_KIND_TEXT[n.kind]} · {CONCERN_AREA_TEXT[n.concern]} · {n.counsellorName}
                    {n.safeguarding && <span className="ml-1 font-semibold text-red-700">safeguarding</span>}
                    {n.nextDate ? ` · next ${when(n.nextDate)}` : ''}
                  </p>
                  {n.readable ? (
                    <>
                      <p className="mt-1 whitespace-pre-wrap text-sm">{n.notes}</p>
                      {n.plan && <p className="mt-1 text-sm text-slate-600">Plan: {n.plan}</p>}
                      {n.referredTo && <p className="text-sm text-slate-600">Referred to: {n.referredTo}</p>}
                    </>
                  ) : (
                    <p className="mt-1 text-sm italic text-slate-500">Private to the counsellor.</p>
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
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {!card ? (
        <StudentPicker label="Student in the sick room" onPick={open} />
      ) : (
        <div className="space-y-3" aria-label="Health card">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">
              {studentName(card.student)} · {classLabel(card.student)}
              {card.student.bloodGroup ? ` · blood group ${card.student.bloodGroup}` : ''}
            </h3>
            <button type="button" className={ru.btnGhost} onClick={() => setCard(null)}>
              Cancel
            </button>
          </div>
          {(m?.allergies || m?.conditions || m?.emergencyNotes) && (
            <div className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-900">
              {m?.allergies && <p>Allergies: {m.allergies}</p>}
              {m?.conditions && <p>Conditions: {m.conditions}</p>}
              {m?.emergencyNotes && <p>Emergency: {m.emergencyNotes}</p>}
            </div>
          )}
          <p className="text-sm">
            {card.guardians.map((g) => (
              <span key={g.name + g.phone} className="mr-3">
                {g.name} ({g.relationship}) {g.phone && <a className="text-sky-700 underline" href={`tel:${g.phone}`}>{g.phone}</a>}
              </span>
            ))}
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={ru.label}>
              Complaint *
              <input className={ru.input} value={form.complaint} onChange={(e) => setForm({ ...form, complaint: e.target.value })} />
            </label>
            <label className={ru.label}>
              Temperature (°C)
              <input className={ru.input} inputMode="decimal" value={form.temperatureC} onChange={(e) => setForm({ ...form, temperatureC: e.target.value })} />
            </label>
            <label className={ru.label}>
              Outcome
              <select className={ru.select} value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })}>
                {Object.entries(OUTCOME_TEXT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className={ru.label}>
              Treatment
              <input className={ru.input} value={form.treatment} onChange={(e) => setForm({ ...form, treatment: e.target.value })} />
            </label>
            <label className={ru.label}>
              Medicine given
              <input className={ru.input} value={form.medicineGiven} onChange={(e) => setForm({ ...form, medicineGiven: e.target.value })} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.notifyParent || ['sent_home', 'hospital'].includes(form.outcome)} disabled={['sent_home', 'hospital'].includes(form.outcome)} onChange={(e) => setForm({ ...form, notifyParent: e.target.checked })} /> Tell parents in the app
          </label>
          <button type="button" className={ru.btnPrimary} disabled={!form.complaint.trim()} onClick={save}>
            Save visit
          </button>
        </div>
      )}
      <h3 className={ru.sectionTitle}>Last 30 days</h3>
      {visits.length === 0 ? (
        <p className="text-sm text-slate-500">No visits.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-500">
              <th className="py-1">When</th>
              <th>Student</th>
              <th>Complaint</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {visits.map((v) => (
              <tr key={v._id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1">{whenTime(v.at)}</td>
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
  const [data, setData] = useState<WelfareStaff | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    welfareApi
      .staff()
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load staff')));
  }, []);
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-slate-500">Loading…</p>;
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
    <section className={`${ru.card} space-y-3`}>
      <p className="text-sm text-slate-600">Counsellors can read and write counselling notes. Nurses can record sick-room visits and see students’ allergies. Librarians run the library desk and wardens run the hostel desk. Office staff can always do all of these except read counselling notes.</p>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500">
            <th className="py-1">Staff</th>
            {DUTIES.map(([k, label]) => (
              <th key={k}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.staff.map((s) => (
            <tr key={s._id} className="border-t border-slate-100 dark:border-slate-800">
              <td className="py-1">
                {s.name} <span className="text-xs text-slate-500">{s.email}</span>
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
      <button type="button" className={ru.btnPrimary} onClick={save}>
        Save
      </button>
    </section>
  );
}

export default Welfare;
