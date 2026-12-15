import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { APPRAISAL_STATUS, Appraisal, HrSettings, LEAVE_STATUS, Leave, MonthDays, REGISTER_STATUS, RegisterRow, Staff, WEEKDAYS, fullName, fyOf, hrApi, iso, thisMonth, today } from './hrApi';

type Tab = 'staff' | 'register' | 'leave' | 'appraisals' | 'settings';

/** Staff records, the daily staff register, leave and appraisals: for the Office, the admin and the accountant. */
export function StaffDesk() {
  const { user } = useAuth();
  const r = String(user?.role || '');
  const isAdmin = r === 'admin';
  const isOffice = r === 'admin' || r === 'registrar';
  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'staff', label: 'Staff', show: true },
    { id: 'register', label: 'Staff register', show: isOffice },
    { id: 'leave', label: 'Leave', show: true },
    { id: 'appraisals', label: 'Appraisals', show: isAdmin },
    { id: 'settings', label: 'Settings', show: isAdmin },
  ];
  const [tab, setTab] = useState<Tab>('staff');
  return (
    <div className={ru.page}>
      <div>
        <h1 className={ru.title}>Staff</h1>
        <p className={ru.subtitle}>Everyone who works at the school, the daily staff register, leave and yearly reviews.</p>
      </div>
      <div className={ru.tabRow} role="tablist">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? ru.tabActive : ru.tab} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
      </div>
      {tab === 'staff' && <StaffList canEdit={isOffice} canMoney={r === 'admin' || r === 'accountant'} />}
      {tab === 'register' && <StaffRegister />}
      {tab === 'leave' && <LeaveDesk canDecide={isOffice} />}
      {tab === 'appraisals' && <Appraisals />}
      {tab === 'settings' && <HrSettingsPanel />}
    </div>
  );
}

function StaffList({ canEdit, canMoney }: { canEdit: boolean; canMoney: boolean }) {
  const [rows, setRows] = useState<Staff[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    hrApi
      .list({ q: q || undefined, status })
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load staff')));
  }, [q, status]);
  useEffect(load, [load]);
  if (open) return <StaffRecordEditor id={open === 'new' ? null : open} canEdit={canEdit} canMoney={canMoney} onClose={() => (setOpen(null), load())} />;
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className="flex flex-wrap items-end gap-2">
        <label className={ru.label}>
          Search
          <input className={ru.input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, code, designation or phone" />
        </label>
        <label className={ru.label}>
          Show
          <select className={ru.select} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Working here</option>
            <option value="left">Left</option>
            <option value="all">Everyone</option>
          </select>
        </label>
        {canEdit && (
          <>
            <button className={ru.btnPrimary} onClick={() => setOpen('new')}>
              Add staff member
            </button>
            <button
              className={ru.btnSecondary}
              onClick={() =>
                hrApi
                  .fromLogins()
                  .then((r) => (setMsg(r.data.added ? `Added ${r.data.added} staff from their logins.` : 'Everyone with a staff login already has a record.'), load()))
                  .catch((err) => setError(errorMessage(err, 'Could not add staff')))
              }
            >
              Add everyone with a login
            </button>
          </>
        )}
      </div>
      <div className={ru.list}>
        {rows.length === 0 && <div className={ru.empty}>No staff yet.</div>}
        {rows.map((s) => (
          <button key={s._id} className={`${ru.listItem} flex w-full items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800`} onClick={() => setOpen(s._id)}>
            <span>
              <span className="font-medium">{fullName(s)}</span> <span className={ru.muted}>{s.employeeCode}</span>
              <span className={`${ru.muted} block`}>{[s.designation, s.department, s.phone].filter(Boolean).join(' · ')}</span>
            </span>
            <span className={s.status === 'active' ? ru.pillOk : ru.pillOff}>{s.status === 'active' ? (s.staffType === 'non_teaching' ? 'Non-teaching' : 'Teaching') : 'Left'}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const GENERAL_FIELDS: { key: keyof Staff; label: string; type?: string }[] = [
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'designation', label: 'Designation' },
  { key: 'department', label: 'Department' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'joiningDate', label: 'Joined on', type: 'date' },
  { key: 'dateOfBirth', label: 'Date of birth', type: 'date' },
  { key: 'qualifications', label: 'Qualifications' },
];

function StaffRecordEditor({ id, canEdit, canMoney, onClose }: { id: string | null; canEdit: boolean; canMoney: boolean; onClose: () => void }) {
  const [s, setS] = useState<Partial<Staff>>({ staffType: 'teaching', employment: 'permanent', gender: 'undisclosed' });
  const [ids, setIds] = useState<Record<string, string>>({});
  const [bank, setBank] = useState<Record<string, string>>({});
  const [days, setDays] = useState<MonthDays | null>(null);
  const [docTypes, setDocTypes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    hrApi
      .settings()
      .then((r) => setDocTypes(r.data.documentTypes))
      .catch(() => undefined);
    if (!id) return;
    hrApi
      .get(id)
      .then((r) => {
        setS(r.data);
        setIds({ pan: r.data.ids?.pan || '', uan: r.data.ids?.uan || '', esiNumber: r.data.ids?.esiNumber || '', aadhaar: r.data.ids?.aadhaarLast4 || '' });
        setBank({ accountName: r.data.bank?.accountName || '', accountNumber: r.data.bank?.accountNumber || '', ifsc: r.data.bank?.ifsc || '', bankName: r.data.bank?.bankName || '' });
      })
      .catch((err) => setError(errorMessage(err, 'Could not load the record')));
    hrApi
      .month(id, thisMonth())
      .then((r) => setDays(r.data))
      .catch(() => undefined);
  }, [id]);
  const set = (k: keyof Staff, v: unknown) => setS((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setError('');
    setMsg('');
    try {
      const general: Partial<Staff> = {};
      for (const f of GENERAL_FIELDS) (general as Record<string, unknown>)[f.key] = f.type === 'date' ? iso(s[f.key] as string) || null : s[f.key];
      Object.assign(general, { gender: s.gender, staffType: s.staffType, employment: s.employment });
      if (!id) {
        await hrApi.create(general);
        onClose();
        return;
      }
      if (canEdit) await hrApi.update(id, general);
      if (canMoney) await hrApi.update(id, { ids, bank });
      setMsg('Saved.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  const markLeft = async () => {
    const when = window.prompt('Last working day (YYYY-MM-DD)', today());
    if (!when || !id) return;
    const reason = window.prompt('Reason for leaving') || '';
    try {
      await hrApi.update(id, { leavingDate: when, leavingReason: reason, status: 'left' } as Partial<Staff>);
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <div className="space-y-4">
      <button className={ru.backLink} onClick={onClose}>
        ← All staff
      </button>
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className={ru.card}>
        <div className={ru.cardHead}>
          <h2 className={ru.cardTitle}>{id ? `${fullName(s)} (${s.employeeCode})` : 'New staff member'}</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {GENERAL_FIELDS.map((f) => (
            <label key={f.key} className={ru.label}>
              {f.label}
              <input className={ru.input} type={f.type || 'text'} disabled={!canEdit} value={f.type === 'date' ? iso(s[f.key] as string) : String(s[f.key] ?? '')} onChange={(e) => set(f.key, e.target.value)} />
            </label>
          ))}
          <label className={ru.label}>
            Gender
            <select className={ru.select} disabled={!canEdit} value={s.gender} onChange={(e) => set('gender', e.target.value)}>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
              <option value="undisclosed">Not given</option>
            </select>
          </label>
          <label className={ru.label}>
            Type
            <select className={ru.select} disabled={!canEdit} value={s.staffType} onChange={(e) => set('staffType', e.target.value)}>
              <option value="teaching">Teaching</option>
              <option value="non_teaching">Non-teaching</option>
            </select>
          </label>
          <label className={ru.label}>
            Employment
            <select className={ru.select} disabled={!canEdit} value={s.employment} onChange={(e) => set('employment', e.target.value)}>
              <option value="permanent">Permanent</option>
              <option value="probation">On probation</option>
              <option value="contract">Contract</option>
              <option value="part_time">Part time</option>
              <option value="visiting">Visiting</option>
            </select>
          </label>
        </div>
      </div>
      {id && canMoney && (
        <div className={ru.card}>
          <h2 className={ru.sectionTitle}>Bank and statutory details (only the admin and the accountant see these)</h2>
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              ['pan', 'PAN'],
              ['aadhaar', 'Aadhaar (last 4 kept)'],
              ['uan', 'UAN (PF)'],
              ['esiNumber', 'ESI number'],
            ].map(([k, label]) => (
              <label key={k} className={ru.label}>
                {label}
                <input className={ru.input} value={ids[k] || ''} onChange={(e) => setIds((x) => ({ ...x, [k]: e.target.value }))} />
              </label>
            ))}
            {[
              ['accountName', 'Name on account'],
              ['accountNumber', 'Account number'],
              ['ifsc', 'IFSC'],
              ['bankName', 'Bank'],
            ].map(([k, label]) => (
              <label key={k} className={ru.label}>
                {label}
                <input className={ru.input} value={bank[k] || ''} onChange={(e) => setBank((x) => ({ ...x, [k]: e.target.value }))} />
              </label>
            ))}
          </div>
        </div>
      )}
      {(canEdit || canMoney) && (
        <div className="flex gap-2">
          <button className={ru.btnPrimary} onClick={() => void save()}>
            {id ? 'Save' : 'Add'}
          </button>
          {id && canEdit && s.status === 'active' && (
            <button className={ru.btnDanger} onClick={() => void markLeft()}>
              Mark as left
            </button>
          )}
        </div>
      )}
      {id && days && (
        <div className={ru.cardMuted}>
          <h2 className={ru.sectionTitle}>This month so far</h2>
          <p className={ru.muted}>
            {days.workingDays} working days · {days.present} present · {days.paidLeave} paid leave · {days.absent} absent · {days.lopDays} without pay
            {days.unrecordedLeave ? ` · ${days.unrecordedLeave} marked on leave with no request` : ''}
          </p>
        </div>
      )}
      {id && (
        <div className={ru.card}>
          <h2 className={ru.sectionTitle}>Documents</h2>
          <div className={ru.list}>
            {docTypes.map((t) => {
              const d = s.documents?.find((x) => x.type === t);
              return (
                <div key={t} className={`${ru.listItem} flex items-center justify-between`}>
                  <span>{t}</span>
                  <select
                    aria-label={`${t} status`}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900"
                    disabled={!canEdit}
                    value={d?.status || 'pending'}
                    onChange={(e) =>
                      hrApi
                        .setDocument(id, { type: t, status: e.target.value })
                        .then((r) => setS(r.data))
                        .catch((err) => setError(errorMessage(err, 'Could not save')))
                    }
                  >
                    <option value="pending">Not received</option>
                    <option value="received">Received</option>
                    <option value="verified">Checked</option>
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function StaffRegister() {
  const [date, setDate] = useState(today());
  const [data, setData] = useState<{ holiday: string; saved: boolean; rows: RegisterRow[] } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    setMsg('');
    hrApi
      .register(date)
      .then((r) => setData({ ...r.data, rows: r.data.rows.map((x) => ({ ...x, status: x.status || 'present' })) }))
      .catch((err) => setError(errorMessage(err, 'Could not load the register')));
  }, [date]);
  const setRow = (i: number, patch: Partial<RegisterRow>) => setData((d) => (d ? { ...d, rows: d.rows.map((x, j) => (j === i ? { ...x, ...patch } : x)) } : d));
  const save = () =>
    data &&
    hrApi
      .saveRegister(
        date,
        data.rows.map((x) => ({ staffId: x.staff._id, status: x.status, inTime: x.inTime, outTime: x.outTime, note: x.note }))
      )
      .then((r) => setMsg(`Saved ${r.data.saved}.`))
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className="flex items-end gap-2">
        <label className={ru.label}>
          Date
          <input className={ru.input} type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button className={ru.btnPrimary} onClick={() => void save()}>
          Save register
        </button>
      </div>
      {data?.holiday && <div className={ru.alertInfo}>{data.holiday}. You can still mark anyone who came in.</div>}
      <div className={ru.list}>
        {data?.rows.length === 0 && <div className={ru.empty}>Add staff first.</div>}
        {data?.rows.map((x, i) => (
          <div key={x.staff._id} className={`${ru.listItem} flex flex-wrap items-center gap-2`}>
            <span className="min-w-[12rem] flex-1">
              {fullName(x.staff)} <span className={ru.muted}>{x.staff.designation}</span>
              {x.onLeave && <span className={`${ru.pillWarn} ml-2`}>{x.note}</span>}
            </span>
            <select aria-label={`${fullName(x.staff)} status`} className="rounded-lg border border-slate-200 px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900" value={x.status} onChange={(e) => setRow(i, { status: e.target.value })}>
              {Object.entries(REGISTER_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <input aria-label="In" className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900" type="time" value={x.inTime} onChange={(e) => setRow(i, { inTime: e.target.value })} />
            <input aria-label="Out" className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-sm dark:border-slate-600 dark:bg-slate-900" type="time" value={x.outTime} onChange={(e) => setRow(i, { outTime: e.target.value })} />
          </div>
        ))}
      </div>
    </div>
  );
}

function LeaveDesk({ canDecide }: { canDecide: boolean }) {
  const [status, setStatus] = useState('requested');
  const [rows, setRows] = useState<Leave[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    hrApi
      .leave({ status: status || undefined })
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load leave')));
  }, [status]);
  useEffect(load, [load]);
  const decide = (id: string, s: string) => {
    const note = s === 'rejected' ? window.prompt('Why not? (the staff member sees this)') || '' : '';
    hrApi
      .decideLeave(id, s, note)
      .then(load)
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  };
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      <label className={ru.label}>
        Show
        <select className={ru.select} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="requested">Waiting for a decision</option>
          <option value="approved">Approved</option>
          <option value="">All</option>
        </select>
      </label>
      <div className={ru.list}>
        {rows.length === 0 && <div className={ru.empty}>Nothing here.</div>}
        {rows.map((l) => (
          <div key={l._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
            <span>
              <span className="font-medium">{fullName(l.staff)}</span> · {l.typeCode} · {iso(l.from)}
              {l.to !== l.from ? ` to ${iso(l.to)}` : ''} ({l.days} day{l.days === 1 ? '' : 's'})<span className={`${ru.muted} block`}>{l.reason}</span>
            </span>
            {l.status === 'requested' && canDecide ? (
              <span className="flex gap-2">
                <button className={ru.btnPrimary} onClick={() => decide(l._id, 'approved')}>
                  Approve
                </button>
                <button className={ru.btnSecondary} onClick={() => decide(l._id, 'rejected')}>
                  Turn down
                </button>
              </span>
            ) : (
              <span className={l.status === 'approved' ? ru.pillOk : ru.pill}>{LEAVE_STATUS[l.status]}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Appraisals() {
  const [year, setYear] = useState(fyOf());
  const [rows, setRows] = useState<Appraisal[]>([]);
  const [open, setOpen] = useState<Appraisal | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    hrApi
      .appraisals(year)
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load appraisals')));
  }, [year]);
  useEffect(load, [load]);
  const save = async (share: boolean) => {
    if (!open) return;
    try {
      await hrApi.saveAppraisal(open._id, { criteria: open.criteria.map((c) => ({ _id: c._id, reviewer: c.reviewer, comment: c.comment })), reviewerNote: open.reviewerNote, goals: open.goals, share });
      setOpen(null);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  if (open)
    return (
      <div className="space-y-3">
        <button className={ru.backLink} onClick={() => setOpen(null)}>
          ← All reviews
        </button>
        {error && <div className={ru.alertError}>{error}</div>}
        <div className={ru.card}>
          <h2 className={ru.cardTitle}>
            {fullName(open.staff)} · {open.year} · {APPRAISAL_STATUS[open.status]}
          </h2>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th>Point</th>
                <th>Weight</th>
                <th>Their rating</th>
                <th>Your rating (1 to 5)</th>
                <th>Comment</th>
              </tr>
            </thead>
            <tbody>
              {open.criteria.map((c, i) => (
                <tr key={c._id}>
                  <td className="py-1">{c.name}</td>
                  <td>{c.weight}%</td>
                  <td>{c.self ?? '–'}</td>
                  <td>
                    <select aria-label={`Rating for ${c.name}`} className="rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={c.reviewer ?? ''} onChange={(e) => setOpen({ ...open, criteria: open.criteria.map((x, j) => (j === i ? { ...x, reviewer: e.target.value ? Number(e.target.value) : null } : x)) })}>
                      <option value="">–</option>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input className="w-full rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={c.comment} onChange={(e) => setOpen({ ...open, criteria: open.criteria.map((x, j) => (j === i ? { ...x, comment: e.target.value } : x)) })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {open.selfNote && <p className={`${ru.muted} mt-3`}>Their note: {open.selfNote}</p>}
          <label className={`${ru.label} mt-3`}>
            Your note
            <textarea className={ru.input} value={open.reviewerNote} onChange={(e) => setOpen({ ...open, reviewerNote: e.target.value })} />
          </label>
          <label className={`${ru.label} mt-3`}>
            Goals for next year
            <textarea className={ru.input} value={open.goals} onChange={(e) => setOpen({ ...open, goals: e.target.value })} />
          </label>
          <div className="mt-3 flex gap-2">
            <button className={ru.btnSecondary} onClick={() => void save(false)}>
              Save
            </button>
            <button className={ru.btnPrimary} onClick={() => void save(true)}>
              Share with them
            </button>
          </div>
        </div>
      </div>
    );
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className="flex items-end gap-2">
        <label className={ru.label}>
          Year
          <input className={ru.input} value={year} onChange={(e) => setYear(e.target.value)} />
        </label>
        <button
          className={ru.btnPrimary}
          onClick={() =>
            hrApi
              .startAppraisals(year)
              .then((r) => (setMsg(r.data.started ? `Started reviews for ${r.data.started} staff. They can now rate themselves.` : 'Everyone already has a review for this year.'), load()))
              .catch((err) => setError(errorMessage(err, 'Could not start')))
          }
        >
          Start reviews for everyone
        </button>
      </div>
      <div className={ru.list}>
        {rows.length === 0 && <div className={ru.empty}>No reviews for {year} yet.</div>}
        {rows.map((a) => (
          <button key={a._id} className={`${ru.listItem} flex w-full justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800`} onClick={() => setOpen(a)}>
            <span>{fullName(a.staff)}</span>
            <span className="flex items-center gap-2">
              {a.score !== null && <span className={ru.muted}>{a.score} / 5</span>}
              <span className={a.status === 'shared' ? ru.pillOk : a.status === 'with_reviewer' ? ru.pillWarn : ru.pill}>{APPRAISAL_STATUS[a.status]}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function HrSettingsPanel() {
  const [s, setS] = useState<HrSettings | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    hrApi
      .settings()
      .then((r) => setS(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load settings')));
  }, []);
  if (!s) return error ? <div className={ru.alertError}>{error}</div> : null;
  const total = s.appraisalCriteria.reduce((a, c) => a + Number(c.weight || 0), 0);
  const save = () =>
    hrApi
      .saveSettings({ leaveTypes: s.leaveTypes, weeklyOff: s.weeklyOff, holidays: s.holidays, appraisalCriteria: s.appraisalCriteria })
      .then((r) => (setS(r.data), setMsg('Saved.'), setError('')))
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  return (
    <div className="space-y-4">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>Leave each year</h2>
        {s.leaveTypes.map((t, i) => (
          <div key={i} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <input aria-label="Code" className="w-20 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={t.code} onChange={(e) => setS({ ...s, leaveTypes: s.leaveTypes.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)) })} />
            <input aria-label="Name" className="w-48 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={t.name} onChange={(e) => setS({ ...s, leaveTypes: s.leaveTypes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <input aria-label="Days" className="w-20 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" type="number" value={t.daysPerYear} onChange={(e) => setS({ ...s, leaveTypes: s.leaveTypes.map((x, j) => (j === i ? { ...x, daysPerYear: Number(e.target.value) } : x)) })} />
            <label>
              <input type="checkbox" checked={t.paid} onChange={(e) => setS({ ...s, leaveTypes: s.leaveTypes.map((x, j) => (j === i ? { ...x, paid: e.target.checked } : x)) })} /> Paid
            </label>
          </div>
        ))}
        <button className={ru.btnGhost} onClick={() => setS({ ...s, leaveTypes: [...s.leaveTypes, { code: '', name: '', daysPerYear: 0, paid: true, active: true }] })}>
          + Add a leave type
        </button>
      </div>
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>Weekly off</h2>
        <div className="flex flex-wrap gap-3 text-sm">
          {WEEKDAYS.map((d, i) => (
            <label key={d}>
              <input type="checkbox" checked={s.weeklyOff.includes(i)} onChange={(e) => setS({ ...s, weeklyOff: e.target.checked ? [...s.weeklyOff, i] : s.weeklyOff.filter((x) => x !== i) })} /> {d}
            </label>
          ))}
        </div>
        <h2 className={`${ru.sectionTitle} mt-4`}>Holidays</h2>
        {s.holidays.map((h, i) => (
          <div key={i} className="mb-2 flex gap-2 text-sm">
            <input aria-label="Holiday date" type="date" className="rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={iso(h.date)} onChange={(e) => setS({ ...s, holidays: s.holidays.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) })} />
            <input aria-label="Holiday name" className="w-56 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={h.name} onChange={(e) => setS({ ...s, holidays: s.holidays.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <button className={ru.btnGhost} onClick={() => setS({ ...s, holidays: s.holidays.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
        ))}
        <button className={ru.btnGhost} onClick={() => setS({ ...s, holidays: [...s.holidays, { date: today(), name: '' }] })}>
          + Add a holiday
        </button>
      </div>
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>Appraisal points (weights add up to 100; now {total})</h2>
        {s.appraisalCriteria.map((c, i) => (
          <div key={i} className="mb-2 flex gap-2 text-sm">
            <input aria-label="Point" className="w-72 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={c.name} onChange={(e) => setS({ ...s, appraisalCriteria: s.appraisalCriteria.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <input aria-label="Weight" type="number" className="w-20 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={c.weight} onChange={(e) => setS({ ...s, appraisalCriteria: s.appraisalCriteria.map((x, j) => (j === i ? { ...x, weight: Number(e.target.value) } : x)) })} />
          </div>
        ))}
      </div>
      <button className={ru.btnPrimary} onClick={() => void save()}>
        Save settings
      </button>
    </div>
  );
}
