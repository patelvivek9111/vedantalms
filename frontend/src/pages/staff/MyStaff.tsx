import React, { useCallback, useEffect, useState } from 'react';
import { monthLabel } from '../../utils/localDateTime';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { APPRAISAL_STATUS, Appraisal, LEAVE_STATUS, Letterhead, MyOverview, Payslip, hrApi, inr, iso, payrollApi, today } from './hrApi';
import { dayText } from '../../utils/plainText';

type Tab = 'leave' | 'payslips' | 'review';

/** For anyone on the staff: leave balance and requests, payslips once a month is locked, and the yearly review. */
export function MyStaff() {
  const [data, setData] = useState<MyOverview | null>(null);
  const [tab, setTab] = useState<Tab>('leave');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    hrApi
      .me()
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load your details')));
  }, []);
  useEffect(load, [load]);
  return (
    <div className="ms-theme ms-app mx-auto w-full max-w-4xl space-y-4 px-4 py-6 text-ms-ink">
      <div>
        <h1 className={ru.title}>My work</h1>
        <p className={ru.subtitle}>Your leave, payslips and yearly review.</p>
      </div>
      {error && <div className={ru.alertInfo}>{error}</div>}
      {data && (
        <>
          <div className={ru.tabRow} role="tablist">
            {(
              [
                ['leave', 'Leave'],
                ['payslips', 'Payslips'],
                ['review', 'Review'],
              ] as [Tab, string][]
            ).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </div>
          {tab === 'leave' && <MyLeave data={data} onChange={load} />}
          {tab === 'payslips' && <MyPayslips />}
          {tab === 'review' && <MyReview appraisal={data.appraisal} onChange={load} />}
        </>
      )}
    </div>
  );
}

function MyLeave({ data, onChange }: { data: MyOverview; onChange: () => void }) {
  const [form, setForm] = useState({ typeCode: data.balances.types[0]?.code || '', from: today(), to: today(), halfDay: false, reason: '' });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const ask = () =>
    hrApi
      .requestLeave(form)
      .then((r) => (setMsg(`Asked for ${r.data.days} day${r.data.days === 1 ? '' : 's'}. The office will let you know.`), setError(''), setForm({ ...form, reason: '' }), onChange()))
      .catch((err) => setError(errorMessage(err, 'Could not ask for leave')));
  const cancel = (id: string) =>
    hrApi
      .decideLeave(id, 'cancelled')
      .then(onChange)
      .catch((err) => setError(errorMessage(err, 'Could not cancel')));
  const a = data.attendance;
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className="grid gap-3 sm:grid-cols-3">
        {data.balances.types
          .filter((t) => t.paid)
          .map((t) => (
            <div key={t.code} className={ru.kpi}>
              <div className={ru.kpiLabel}>{t.name}</div>
              <div className="mt-2 text-2xl font-semibold">{t.left}</div>
              <div className={ru.muted}>
                left of {t.allowed} · {t.used} taken{t.pending ? ` · ${t.pending} waiting` : ''}
              </div>
            </div>
          ))}
      </div>
      {a && (
        <p className={ru.muted}>
          This month: {a.present} days present of {a.workingDays} working days{a.lopDays ? `, ${a.lopDays} without pay` : ''}.
        </p>
      )}
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>Ask for leave</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className={ru.label}>
            Type
            <select className={ru.select} value={form.typeCode} onChange={(e) => setForm({ ...form, typeCode: e.target.value })}>
              {data.balances.types.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className={ru.label}>
            From
            <input className={ru.input} type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value, to: e.target.value > form.to ? e.target.value : form.to })} />
          </label>
          <label className={ru.label}>
            To
            <input className={ru.input} type="date" min={form.from} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
          </label>
          {form.from === form.to && (
            <label className="text-sm">
              <input type="checkbox" checked={form.halfDay} onChange={(e) => setForm({ ...form, halfDay: e.target.checked })} /> Half day
            </label>
          )}
        </div>
        <label className={`${ru.label} mt-2`}>
          Reason
          <input className={ru.input} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
        </label>
        <button className={`${ru.btnPrimary} mt-2`} disabled={!form.reason.trim()} onClick={() => void ask()}>
          Send request
        </button>
      </div>
      <div className={ru.list}>
        {data.leave.length === 0 && <div className={ru.empty}>No leave yet this year.</div>}
        {data.leave.map((l) => (
          <div key={l._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
            <span>
              {l.typeCode} · {dayText(l.from)}
              {l.to !== l.from ? ` to ${dayText(l.to)}` : ''} ({l.days} day{l.days === 1 ? '' : 's'}){l.decisionNote && <span className={`${ru.muted} block`}>{l.decisionNote}</span>}
            </span>
            <span className="flex items-center gap-2">
              <span className={l.status === 'approved' ? ru.pillOk : l.status === 'requested' ? ru.pillWarn : ru.pillOff}>{LEAVE_STATUS[l.status]}</span>
              {(l.status === 'requested' || (l.status === 'approved' && iso(l.from) > today())) && (
                <button className={ru.btnGhost} onClick={() => void cancel(l._id)}>
                  Cancel
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MyPayslips() {
  const [rows, setRows] = useState<Payslip[] | null>(null);
  const [open, setOpen] = useState<Payslip | null>(null);
  const [school, setSchool] = useState<Letterhead | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    payrollApi
      .mine()
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load payslips')));
    // A payslip still opens without its heading.
    payrollApi.letterhead().then((r) => setSchool(r.data)).catch(() => undefined);
  }, []);
  if (error) return <div className={ru.alertError}>{error}</div>;
  if (!rows) return null;
  if (open)
    return (
      <div className="space-y-3">
        <div className="flex gap-2 print:hidden">
          <button className={ru.backLink} onClick={() => setOpen(null)}>
            ← All payslips
          </button>
          <button className={ru.btnSecondary} onClick={() => window.print()}>
            Print
          </button>
        </div>
        <div className={ru.card}>
          {school?.name && (
            <div className="mb-3 flex items-center gap-3 border-b border-ms-line pb-3">
              {school.logo && <img src={school.logo} alt="" className="h-12 w-12 object-contain" />}
              <div>
                <p className="text-lg font-semibold">{school.name}</p>
                {school.address && <p className={ru.muted}>{school.address}</p>}
              </div>
            </div>
          )}
          <h2 className={ru.cardTitle}>Payslip for {monthLabel(open.month)}</h2>
          <p className={ru.muted}>
            {open.staff.name} · {open.staff.employeeCode} · {open.staff.designation}
            {open.staff.uan ? ` · UAN ${open.staff.uan}` : ''} · paid to {open.staff.bankAccount}
          </p>
          <p className={ru.muted}>
            Paid for {open.days.paid} of {open.days.working} working days{open.days.lop ? ` (${open.days.lop} without pay)` : ''}
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className={ru.sectionTitle}>Earnings</h3>
              {open.earnings.map((e, i) => (
                <div key={i} className="flex justify-between text-sm">
                  <span>{e.name}</span>
                  <span>{inr(e.amount)}</span>
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t pt-1 text-sm font-medium">
                <span>Gross</span>
                <span>{inr(open.gross)}</span>
              </div>
            </div>
            <div>
              <h3 className={ru.sectionTitle}>Deductions</h3>
              {open.deductions.map((e, i) => (
                <div key={i} className="flex justify-between text-sm">
                  <span>{e.name}</span>
                  <span>{inr(e.amount)}</span>
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t pt-1 text-sm font-medium">
                <span>Total</span>
                <span>{inr(open.totalDeductions)}</span>
              </div>
            </div>
          </div>
          <p className="mt-3 text-lg font-semibold">Net pay {inr(open.net)}</p>
        </div>
      </div>
    );
  return (
    <div className={ru.list}>
      {rows.length === 0 && <div className={ru.empty}>No payslips yet. They show here once the school locks a month.</div>}
      {rows.map((p) => (
        <button key={p._id} className={`${ru.listItem} flex w-full justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800`} onClick={() => setOpen(p)}>
          <span>{monthLabel(p.month)}</span>
          <span className="font-medium">{inr(p.net)}</span>
        </button>
      ))}
    </div>
  );
}

function MyReview({ appraisal, onChange }: { appraisal: Appraisal | null; onChange: () => void }) {
  const [a, setA] = useState<Appraisal | null>(appraisal);
  const [error, setError] = useState('');
  useEffect(() => setA(appraisal), [appraisal]);
  if (!a) return <div className={ru.empty}>No review has been started for you yet.</div>;
  const editable = a.status === 'self_review';
  const save = (submit: boolean) =>
    hrApi
      .saveAppraisal(a._id, { criteria: a.criteria.map((c) => ({ _id: c._id, self: c.self })), selfNote: a.selfNote, submit })
      .then(onChange)
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  return (
    <div className={ru.card}>
      {error && <div className={ru.alertError}>{error}</div>}
      <h2 className={ru.cardTitle}>
        Review for {a.year} · {APPRAISAL_STATUS[a.status]}
        {a.score !== null && ` · score ${a.score} / 5`}
      </h2>
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500">
            <th>Point</th>
            <th>Weight</th>
            <th>Your rating (1 to 5)</th>
            {a.status === 'shared' && <th>Reviewer</th>}
            {a.status === 'shared' && <th>Comment</th>}
          </tr>
        </thead>
        <tbody>
          {a.criteria.map((c, i) => (
            <tr key={c._id}>
              <td className="py-1">{c.name}</td>
              <td>{c.weight}%</td>
              <td>
                <select aria-label={`Your rating for ${c.name}`} disabled={!editable} className={ru.field} value={c.self ?? ''} onChange={(e) => setA({ ...a, criteria: a.criteria.map((x, j) => (j === i ? { ...x, self: e.target.value ? Number(e.target.value) : null } : x)) })}>
                  <option value="">–</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </td>
              {a.status === 'shared' && <td>{c.reviewer}</td>}
              {a.status === 'shared' && <td>{c.comment}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <label className={`${ru.label} mt-3`}>
        Your note
        <textarea className={ru.input} disabled={!editable} value={a.selfNote} onChange={(e) => setA({ ...a, selfNote: e.target.value })} />
      </label>
      {a.status === 'shared' && (a.reviewerNote || a.goals) && (
        <div className={`${ru.cardMuted} mt-3 text-sm`}>
          {a.reviewerNote && <p>{a.reviewerNote}</p>}
          {a.goals && <p className="mt-2">Goals: {a.goals}</p>}
        </div>
      )}
      {editable && (
        <div className="mt-3 flex gap-2">
          <button className={ru.btnSecondary} onClick={() => void save(false)}>
            Save
          </button>
          <button className={ru.btnPrimary} disabled={a.criteria.some((c) => !c.self)} onClick={() => void save(true)}>
            Send to the reviewer
          </button>
        </div>
      )}
    </div>
  );
}
