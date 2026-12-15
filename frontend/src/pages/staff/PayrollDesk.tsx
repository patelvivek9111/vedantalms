import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from '../registrar/registrarUi';
import { downloadCsv } from '../registrar/registrarApi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { Component, PT_STATES, PayrollSettings, Payslip, Run, Staff, Structure, fullName, inr, payrollApi, rupees, thisMonth, toPaise, today } from './hrApi';

type Tab = 'months' | 'salaries' | 'settings';
const RUN_STATUS: Record<string, string> = { draft: 'Draft', locked: 'Locked', paid: 'Paid' };

function lastMonth() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 7);
}

/** Payroll for the accountant and the school admin. Only the admin locks a month. */
export function PayrollDesk() {
  const { user } = useAuth();
  const isAdmin = String(user?.role || '') === 'admin';
  const [tab, setTab] = useState<Tab>('months');
  return (
    <div className={ru.page}>
      <div>
        <h1 className={ru.title}>Payroll</h1>
        <p className={ru.subtitle}>Salaries each month with PF, ESI, professional tax and TDS, the bank transfer sheet and the PF and ESI files.</p>
      </div>
      <div className={ru.tabRow} role="tablist">
        {(
          [
            ['months', 'Months'],
            ['salaries', 'Salaries'],
            ['settings', 'Settings'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'months' && <Months isAdmin={isAdmin} />}
      {tab === 'salaries' && <Salaries />}
      {tab === 'settings' && <PaySettings />}
    </div>
  );
}

function Months({ isAdmin }: { isAdmin: boolean }) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [month, setMonth] = useState(lastMonth());
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    payrollApi
      .runs()
      .then((r) => setRuns(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load payroll')));
  }, []);
  useEffect(load, [load]);
  const start = () =>
    payrollApi
      .start(month)
      .then((r) => {
        setMsg(r.data.skipped.length ? `Worked out ${r.data.run.totals.count} payslips. No salary set for: ${r.data.skipped.map((s) => s.name).join(', ')}.` : `Worked out ${r.data.run.totals.count} payslips.`);
        setOpen(r.data.run._id);
        load();
      })
      .catch((err) => setError(errorMessage(err, 'Could not start')));
  if (open) return <RunView id={open} isAdmin={isAdmin} onBack={() => (setOpen(null), load())} />;
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className="flex items-end gap-2">
        <label className={ru.label}>
          Month
          <input className={ru.input} type="month" max={thisMonth()} value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <button className={ru.btnPrimary} onClick={() => void start()}>
          Work out this month
        </button>
      </div>
      <div className={ru.list}>
        {runs.length === 0 && <div className={ru.empty}>No payroll yet. Set salaries first, then work out a month.</div>}
        {runs.map((r) => (
          <button key={r._id} className={`${ru.listItem} flex w-full items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800`} onClick={() => setOpen(r._id)}>
            <span>
              <span className="font-medium">{r.month}</span> <span className={ru.muted}>{r.totals.count} staff · net {inr(r.totals.net)}</span>
            </span>
            <span className={r.status === 'paid' ? ru.pillOk : r.status === 'locked' ? ru.pillWarn : ru.pill}>{RUN_STATUS[r.status]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function RunView({ id, isAdmin, onBack }: { id: string; isAdmin: boolean; onBack: () => void }) {
  const [data, setData] = useState<{ run: Run; payslips: Payslip[] } | null>(null);
  const [edit, setEdit] = useState<Payslip | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    payrollApi
      .run(id)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load')));
  }, [id]);
  useEffect(load, [load]);
  if (!data) return error ? <div className={ru.alertError}>{error}</div> : null;
  const { run, payslips } = data;
  const draft = run.status === 'draft';
  const file = async (kind: 'bank-file' | 'pf-file' | 'esi-file' | 'register-file') => {
    try {
      const r = (await payrollApi.file(id, kind)).data;
      downloadCsv(r.filename, r.text);
      setMsg(r.missing.length ? `Downloaded. Left out because details are missing: ${r.missing.join(', ')}.` : 'Downloaded.');
    } catch (err) {
      setError(errorMessage(err, 'Could not make the file'));
    }
  };
  const lock = async () => {
    if (!window.confirm(`Lock ${run.month}? Payslips cannot change after this, staff can see them, and the month goes into the books.`)) return;
    try {
      await payrollApi.lock(id);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not lock'));
    }
  };
  const paid = async () => {
    const reference = window.prompt('Bank reference (UTR or batch number)') || '';
    try {
      await payrollApi.paid(id, { paidOn: today(), reference });
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <div className="space-y-3">
      <button className={ru.backLink} onClick={onBack}>
        ← All months
      </button>
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ['Gross', run.totals.gross],
          ['Deductions', run.totals.deductions],
          ['Net pay', run.totals.net],
          ['Employer PF and ESI', run.totals.employerPf + run.totals.employerEsi],
        ].map(([label, v]) => (
          <div key={label as string} className={ru.kpi}>
            <div className={ru.kpiLabel}>{label}</div>
            <div className="mt-2 text-xl font-semibold">{inr(v as number)}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <span className={run.status === 'paid' ? ru.pillOk : run.status === 'locked' ? ru.pillWarn : ru.pill}>
          {run.month} · {RUN_STATUS[run.status]}
        </span>
        {draft && isAdmin && (
          <button className={ru.btnPrimary} onClick={() => void lock()}>
            Lock this month
          </button>
        )}
        {draft && !isAdmin && <span className={ru.muted}>The school admin locks the month when it looks right.</span>}
        {!draft && (
          <>
            <button className={ru.btnSecondary} onClick={() => void file('bank-file')}>
              Bank transfer sheet
            </button>
            <button className={ru.btnSecondary} onClick={() => void file('pf-file')}>
              PF (ECR) file
            </button>
            <button className={ru.btnSecondary} onClick={() => void file('esi-file')}>
              ESI file
            </button>
            <button className={ru.btnSecondary} onClick={() => void file('register-file')}>
              Pay register
            </button>
          </>
        )}
        {run.status === 'locked' && (
          <button className={ru.btnPrimary} onClick={() => void paid()}>
            Mark as paid
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-2">Staff</th>
              <th>Paid days</th>
              <th>Gross</th>
              <th>PF</th>
              <th>ESI</th>
              <th>PT</th>
              <th>TDS</th>
              <th>Net</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {payslips.map((p) => {
              const d = Object.fromEntries(p.deductions.map((x) => [x.code, x.amount]));
              return (
                <tr key={p._id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-2">
                    {p.staff.name} <span className={ru.muted}>{p.staff.employeeCode}</span>
                    {p.onHold && <span className={`${ru.pillWarn} ml-1`}>On hold</span>}
                    {(p.days.unrecordedLeave || 0) > 0 && <span className={`${ru.pillWarn} ml-1`}>Leave with no request</span>}
                  </td>
                  <td>
                    {p.days.paid} / {p.days.working}
                  </td>
                  <td>{inr(p.gross)}</td>
                  <td>{inr(d.PF || 0)}</td>
                  <td>{inr(d.ESI || 0)}</td>
                  <td>{inr(d.PT || 0)}</td>
                  <td>{inr(d.TDS || 0)}</td>
                  <td className="font-medium">{inr(p.net)}</td>
                  <td>
                    <button className={ru.btnGhost} onClick={() => setEdit(p)}>
                      {draft ? 'Change' : 'View'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {edit && <PayslipEditor slip={edit} editable={draft} onClose={(changed) => (setEdit(null), changed && load())} />}
    </div>
  );
}

function PayslipEditor({ slip, editable, onClose }: { slip: Payslip; editable: boolean; onClose: (changed: boolean) => void }) {
  const [adj, setAdj] = useState(slip.adjustments.map((a) => ({ ...a, rs: rupees(a.amount) })));
  const [tds, setTds] = useState(slip.statutory.tdsOverride === null || slip.statutory.tdsOverride === undefined ? '' : rupees(slip.statutory.tdsOverride));
  const [hold, setHold] = useState(slip.onHold);
  const [error, setError] = useState('');
  const save = async () => {
    try {
      await payrollApi.adjust(slip._id, { adjustments: adj.filter((a) => a.name.trim()).map((a) => ({ name: a.name, kind: a.kind, amount: toPaise(a.rs) })), tdsOverride: tds === '' ? null : toPaise(tds), onHold: hold });
      onClose(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <div className={ru.card}>
      <div className={ru.cardHead}>
        <h2 className={ru.cardTitle}>
          {slip.staff.name} · {slip.month}
        </h2>
        <button className={ru.btnGhost} onClick={() => onClose(false)}>
          Close
        </button>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className={ru.sectionTitle}>Earnings</h3>
          {slip.earnings.map((e, i) => (
            <div key={i} className="flex justify-between text-sm">
              <span>{e.name}</span>
              <span>{inr(e.amount)}</span>
            </div>
          ))}
          <div className="mt-1 flex justify-between border-t pt-1 text-sm font-medium">
            <span>Gross</span>
            <span>{inr(slip.gross)}</span>
          </div>
        </div>
        <div>
          <h3 className={ru.sectionTitle}>Deductions</h3>
          {slip.deductions.map((e, i) => (
            <div key={i} className="flex justify-between text-sm">
              <span>{e.name}</span>
              <span>{inr(e.amount)}</span>
            </div>
          ))}
          <div className="mt-1 flex justify-between border-t pt-1 text-sm font-medium">
            <span>Net pay</span>
            <span>{inr(slip.net)}</span>
          </div>
          {slip.statutory.annualTax !== undefined && (
            <p className={`${ru.muted} mt-2`}>
              Tax for the year, worked out on {inr(slip.statutory.annualTaxable)} ({slip.statutory.regime === 'old' ? 'old' : 'new'} regime): {inr(slip.statutory.annualTax)}
            </p>
          )}
        </div>
      </div>
      {editable && (
        <div className="mt-4 space-y-2">
          <h3 className={ru.sectionTitle}>One-off additions and deductions this month</h3>
          {adj.map((a, i) => (
            <div key={i} className="flex flex-wrap gap-2 text-sm">
              <input aria-label="What for" className="w-56 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" placeholder="Exam duty, advance recovery…" value={a.name} onChange={(e) => setAdj(adj.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <select aria-label="Kind" className="rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={a.kind} onChange={(e) => setAdj(adj.map((x, j) => (j === i ? { ...x, kind: e.target.value as 'earning' | 'deduction' } : x)))}>
                <option value="earning">Add</option>
                <option value="deduction">Deduct</option>
              </select>
              <input aria-label="Amount in rupees" className="w-28 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={a.rs} onChange={(e) => setAdj(adj.map((x, j) => (j === i ? { ...x, rs: e.target.value } : x)))} />
            </div>
          ))}
          <button className={ru.btnGhost} onClick={() => setAdj([...adj, { name: '', kind: 'earning', amount: 0, rs: '' }])}>
            + Add a line
          </button>
          <div className="flex flex-wrap items-end gap-3">
            <label className={ru.label}>
              TDS this month (₹, leave blank to work it out)
              <input className={ru.input} value={tds} onChange={(e) => setTds(e.target.value)} />
            </label>
            <label className="text-sm">
              <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} /> Hold this salary (left out of the bank sheet)
            </label>
          </div>
          <button className={ru.btnPrimary} onClick={() => void save()}>
            Save and work out again
          </button>
        </div>
      )}
    </div>
  );
}

function Salaries() {
  const [data, setData] = useState<{ templates: Structure[]; staff: { staff: Staff; structure: Structure | null; monthlyGross: number }[] } | null>(null);
  const [open, setOpen] = useState<{ staff: Staff; structure: Structure | null } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    payrollApi
      .structures()
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load salaries')));
  }, []);
  useEffect(load, [load]);
  if (open) return <StructureEditor staff={open.staff} current={open.structure} templates={data?.templates || []} onClose={() => (setOpen(null), load())} />;
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      <div className={ru.list}>
        {data?.staff.length === 0 && <div className={ru.empty}>Add staff on the Staff page first.</div>}
        {data?.staff.map((x) => (
          <button key={x.staff._id} className={`${ru.listItem} flex w-full justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800`} onClick={() => setOpen(x)}>
            <span>
              {fullName(x.staff)} <span className={ru.muted}>{x.staff.designation}</span>
            </span>
            {x.structure ? <span>{inr(x.monthlyGross)} a month</span> : <span className={ru.pillWarn}>No salary set</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function StructureEditor({ staff, current, templates, onClose }: { staff: Staff; current: Structure | null; templates: Structure[]; onClose: () => void }) {
  const [comps, setComps] = useState<(Component & { rs: string })[]>((current?.components || []).map((c) => ({ ...c, rs: rupees(c.amount) })));
  const [opts, setOpts] = useState({ pfMember: current?.pfMember ?? true, esiMember: current?.esiMember ?? true, ptApplies: current?.ptApplies ?? true, taxRegime: current?.taxRegime || 'new', declared: rupees(current?.declaredDeductions) });
  const [from, setFrom] = useState(thisMonth());
  const [gross, setGross] = useState('');
  const [error, setError] = useState('');
  const fill = (list: Component[]) => setComps(list.map((c) => ({ ...c, rs: rupees(c.amount) })));
  const total = comps.filter((c) => c.kind === 'earning').reduce((s, c) => s + toPaise(c.rs), 0);
  const save = async (asTemplate?: string) => {
    try {
      const body = { components: comps.map(({ rs, ...c }) => ({ ...c, amount: toPaise(rs) })), pfMember: opts.pfMember, esiMember: opts.esiMember, ptApplies: opts.ptApplies, taxRegime: opts.taxRegime as 'new' | 'old', declaredDeductions: toPaise(opts.declared) };
      if (asTemplate) await payrollApi.saveStructure({ ...body, name: asTemplate });
      else {
        await payrollApi.saveStructure({ ...body, staffId: staff._id, effectiveFrom: from });
        onClose();
      }
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <div className="space-y-3">
      <button className={ru.backLink} onClick={onClose}>
        ← All salaries
      </button>
      {error && <div className={ru.alertError}>{error}</div>}
      <div className={ru.card}>
        <h2 className={ru.cardTitle}>Salary for {fullName(staff)}</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className={ru.label}>
            Monthly gross (₹)
            <input className={ru.input} value={gross} onChange={(e) => setGross(e.target.value)} />
          </label>
          <button
            className={ru.btnSecondary}
            onClick={() =>
              payrollApi
                .suggest(toPaise(gross))
                .then((r) => fill(r.data))
                .catch((err) => setError(errorMessage(err, 'Could not split')))
            }
          >
            Split it for me
          </button>
          {templates.length > 0 && (
            <label className={ru.label}>
              Or start from
              <select className={ru.select} value="" onChange={(e) => fill(templates.find((t) => t._id === e.target.value)?.components || [])}>
                <option value="">Choose a template</option>
                {templates.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th>Code</th>
              <th>Name</th>
              <th>Kind</th>
              <th>₹ a month</th>
              <th>Counts for PF</th>
              <th>Cut for leave without pay</th>
            </tr>
          </thead>
          <tbody>
            {comps.map((c, i) => {
              const up = (p: Partial<Component & { rs: string }>) => setComps(comps.map((x, j) => (j === i ? { ...x, ...p } : x)));
              return (
                <tr key={i}>
                  <td>
                    <input aria-label="Code" className="w-20 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={c.code} onChange={(e) => up({ code: e.target.value.toUpperCase() })} />
                  </td>
                  <td>
                    <input aria-label="Name" className="w-44 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={c.name} onChange={(e) => up({ name: e.target.value })} />
                  </td>
                  <td>
                    <select aria-label="Kind" className="rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={c.kind} onChange={(e) => up({ kind: e.target.value as 'earning' | 'deduction' })}>
                      <option value="earning">Pay</option>
                      <option value="deduction">Deduction</option>
                    </select>
                  </td>
                  <td>
                    <input aria-label="Amount" className="w-28 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={c.rs} onChange={(e) => up({ rs: e.target.value })} />
                  </td>
                  <td>
                    <input type="checkbox" aria-label="Counts for PF" checked={Boolean(c.pfWage)} onChange={(e) => up({ pfWage: e.target.checked })} />
                  </td>
                  <td>
                    <input type="checkbox" aria-label="Cut for leave without pay" checked={c.prorate !== false} onChange={(e) => up({ prorate: e.target.checked })} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button className={ru.btnGhost} onClick={() => setComps([...comps, { code: '', name: '', kind: 'earning', amount: 0, rs: '', prorate: true }])}>
          + Add a line
        </button>
        <p className="mt-2 text-sm font-medium">Monthly gross: {inr(total)}</p>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <label>
            <input type="checkbox" checked={opts.pfMember} onChange={(e) => setOpts({ ...opts, pfMember: e.target.checked })} /> PF member
          </label>
          <label>
            <input type="checkbox" checked={opts.esiMember} onChange={(e) => setOpts({ ...opts, esiMember: e.target.checked })} /> ESI (if pay is within the limit)
          </label>
          <label>
            <input type="checkbox" checked={opts.ptApplies} onChange={(e) => setOpts({ ...opts, ptApplies: e.target.checked })} /> Professional tax
          </label>
          <label>
            Tax regime{' '}
            <select className="rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={opts.taxRegime} onChange={(e) => setOpts({ ...opts, taxRegime: e.target.value as 'new' | 'old' })}>
              <option value="new">New</option>
              <option value="old">Old</option>
            </select>
          </label>
          {opts.taxRegime === 'old' && (
            <label>
              Declared savings for the year (80C and others, ₹){' '}
              <input className="w-28 rounded border border-slate-200 px-2 py-1 dark:border-slate-600 dark:bg-slate-900" value={opts.declared} onChange={(e) => setOpts({ ...opts, declared: e.target.value })} />
            </label>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className={ru.label}>
            Starts from
            <input className={ru.input} type="month" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <button className={ru.btnPrimary} onClick={() => void save()}>
            Save salary
          </button>
          <button
            className={ru.btnSecondary}
            onClick={() => {
              const n = window.prompt('Name this template (like TGT or Driver)');
              if (n) void save(n);
            }}
          >
            Save as a template
          </button>
        </div>
      </div>
    </div>
  );
}

function PaySettings() {
  const [s, setS] = useState<PayrollSettings | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    payrollApi
      .settings()
      .then((r) => setS(r.data.settings))
      .catch((err) => setError(errorMessage(err, 'Could not load settings')));
  }, []);
  if (!s) return error ? <div className={ru.alertError}>{error}</div> : null;
  const save = (body: Record<string, unknown>) =>
    payrollApi
      .saveSettings(body)
      .then((r) => (setS(r.data), setMsg('Saved.'), setError('')))
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  return (
    <div className="space-y-4">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className={ru.alertInfo}>Rates follow the rules in force (PF on wages up to {inr(s.pf.wageCeiling)}, ESI up to {inr(s.esi.wageLimit)} a month). Check professional tax slabs and tax settings with your CA.</div>
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>Professional tax</h2>
        <select aria-label="State" className={ru.select} value={s.pt.state} onChange={(e) => void save({ pt: { state: e.target.value } })}>
          {Object.entries(PT_STATES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <p className={`${ru.muted} mt-2`}>
          {s.pt.slabs.map((x) => `${x.upTo === null ? 'above' : `up to ${inr(x.upTo)}`}: ${inr(x.amount)}`).join(' · ')}
        </p>
      </div>
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>PF, ESI and TDS</h2>
        <div className="flex flex-wrap gap-4 text-sm">
          <label>
            <input type="checkbox" checked={s.pf.enabled} onChange={(e) => void save({ pf: { enabled: e.target.checked } })} /> The school is registered for PF
          </label>
          <label>
            <input type="checkbox" checked={s.pf.capAtCeiling} onChange={(e) => void save({ pf: { capAtCeiling: e.target.checked } })} /> Take PF only on wages up to the limit
          </label>
          <label>
            <input type="checkbox" checked={s.esi.enabled} onChange={(e) => void save({ esi: { enabled: e.target.checked } })} /> The school is registered for ESI
          </label>
          <label>
            <input type="checkbox" checked={s.tds.enabled} onChange={(e) => void save({ tds: { enabled: e.target.checked } })} /> Work out TDS on salary
          </label>
        </div>
      </div>
      <EmployerCodes s={s} onSave={save} />
    </div>
  );
}

function EmployerCodes({ s, onSave }: { s: PayrollSettings; onSave: (body: Record<string, unknown>) => void }) {
  const [employer, setEmployer] = useState({ pfCode: s.employer.pfCode || '', esiCode: s.employer.esiCode || '', tan: s.employer.tan || '', pan: s.employer.pan || '' });
  const [bank, setBank] = useState({ debitAccount: s.bank.debitAccount || '', ifsc: s.bank.ifsc || '', name: s.bank.name || '' });
  return (
    <div className={ru.card}>
      <h2 className={ru.sectionTitle}>School codes and the account salaries are paid from</h2>
      <div className="grid gap-3 sm:grid-cols-4">
        {(
          [
            ['pfCode', 'PF establishment code'],
            ['esiCode', 'ESI code'],
            ['tan', 'TAN'],
            ['pan', 'School PAN'],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className={ru.label}>
            {label}
            <input className={ru.input} value={employer[k]} onChange={(e) => setEmployer({ ...employer, [k]: e.target.value })} />
          </label>
        ))}
        {(
          [
            ['debitAccount', 'Salary account number'],
            ['ifsc', 'Its IFSC'],
            ['name', 'Bank'],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className={ru.label}>
            {label}
            <input className={ru.input} value={bank[k]} onChange={(e) => setBank({ ...bank, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <button className={`${ru.btnPrimary} mt-3`} onClick={() => onSave({ employer, bank })}>
        Save
      </button>
    </div>
  );
}
