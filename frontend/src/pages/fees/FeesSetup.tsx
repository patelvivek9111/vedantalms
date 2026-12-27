import React, { useEffect, useState } from 'react';
import { OpeningDues } from './OpeningDues';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { currentAcademicYear } from '../registrar/timetableApi';
import { FeeHead, Instalment, LateFee, Settings, StudentLite, Structure, classOf, feesApi, inr, nameOf, toPaise, toRupees } from './feesApi';

export function FeesSetup({ canWrite }: { canWrite: boolean }) {
  const [heads, setHeads] = useState<FeeHead[]>([]);
  const [error, setError] = useState('');
  const loadHeads = () =>
    feesApi
      .heads()
      .then((r) => setHeads(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load fee heads')));
  useEffect(() => {
    void loadHeads();
  }, []);
  return (
    <div className="space-y-6">
      {error && <div className={ru.alertError}>{error}</div>}
      <Heads heads={heads} canWrite={canWrite} onChanged={loadHeads} />
      <Structures heads={heads} canWrite={canWrite} />
      <Siblings canWrite={canWrite} />
      <SettingsForm canWrite={canWrite} />
      {canWrite && <OpeningDues />}
    </div>
  );
}

function Heads({ heads, canWrite, onChanged }: { heads: FeeHead[]; canWrite: boolean; onChanged: () => void }) {
  const [form, setForm] = useState({ name: '', gstRate: '0', hsnSac: '', ledgerName: '' });
  const [error, setError] = useState('');
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await feesApi.createHead({ name: form.name, gstRate: Number(form.gstRate), hsnSac: form.hsnSac, ledgerName: form.ledgerName });
      setForm({ name: '', gstRate: '0', hsnSac: '', ledgerName: '' });
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Could not add the fee head'));
    }
  };
  return (
    <section className={ru.card}>
      <div className={ru.cardTitle}>Fee heads</div>
      <p className={`${ru.muted} text-xs`}>Tuition, transport, exam and so on. School tuition is usually GST-exempt; set GST only where it applies.</p>
      {error && <div className={`${ru.alertError} mt-2`}>{error}</div>}
      <ul className="mt-2 flex flex-wrap gap-2">
        {heads.map((h) => (
          <li key={h._id} className={ru.pill}>
            {h.name}
            {h.gstRate ? ` · GST ${h.gstRate}%` : ''}
          </li>
        ))}
        {!heads.length && <li className={ru.muted}>No fee heads yet.</li>}
      </ul>
      {canWrite && (
        <form className="mt-3 grid items-center gap-2 sm:grid-cols-5" onSubmit={add}>
          <input aria-label="Head name" className={`${ru.field} w-full sm:col-span-2`} placeholder="Name, e.g. Tuition" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <select aria-label="GST rate" className={`${ru.field} w-full`} value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: e.target.value })}>
            {[0, 5, 12, 18, 28].map((r) => (
              <option key={r} value={r}>
                {r ? `GST ${r}%` : 'No GST'}
              </option>
            ))}
          </select>
          <input aria-label="Tally ledger" className={`${ru.field} w-full`} placeholder="Tally ledger (optional)" value={form.ledgerName} onChange={(e) => setForm({ ...form, ledgerName: e.target.value })} />
          <button className={ru.btnSecondary} type="submit" disabled={!form.name.trim()}>
            Add head
          </button>
        </form>
      )}
    </section>
  );
}

const blankInstalment = (heads: FeeHead[]): Instalment => ({ label: '', dueDate: '', lines: heads.filter((h) => h.active).map((h) => ({ feeHeadId: h._id, amount: 0 })) });

function Structures({ heads, canWrite }: { heads: FeeHead[]; canWrite: boolean }) {
  const [year, setYear] = useState(currentAcademicYear());
  const [rows, setRows] = useState<Structure[]>([]);
  const [editing, setEditing] = useState<Partial<Structure> | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = () =>
    feesApi
      .structures(year)
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load fee structures')));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  const apply = async (s: Structure) => {
    if (!window.confirm(`Bill every enrolled student in class ${s.classLevels.join(', ')} for "${s.name}"? Students already billed are skipped.`)) return;
    setError('');
    try {
      const r = await feesApi.applyStructure(s._id);
      setNotice(`${r.data.bills} bills created for ${r.data.students} students.`);
      void load();
    } catch (err) {
      setError(errorMessage(err, 'Could not bill the students'));
    }
  };

  return (
    <section className={ru.card}>
      <div className={ru.cardHead}>
        <div className={ru.cardTitle}>Fee structures</div>
        <div className="flex items-center gap-2">
          <input aria-label="Academic year" className={`${ru.field} w-28`} value={year} onChange={(e) => setYear(e.target.value)} />
          {canWrite && !editing && (
            <button className={ru.btnSecondary} disabled={!heads.length} onClick={() => setEditing({ name: '', academicYear: year, classLevels: [], appliesTo: 'all', instalments: [blankInstalment(heads)], lateFee: { mode: 'none', amount: 0, graceDays: 0, cap: 0 } })}>
              New structure
            </button>
          )}
        </div>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {notice && <div className={ru.alertOk}>{notice}</div>}
      {editing ? (
        <StructureEditor heads={heads} initial={editing} onCancel={() => setEditing(null)} onSaved={() => (setEditing(null), void load())} />
      ) : (
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {!rows.length && <li className={ru.muted}>No fee structures for {year}.</li>}
          {rows.map((s) => (
            <li key={s._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-medium">{s.name}</span>
                <span className={`${ru.muted} block text-xs`}>
                  Class {s.classLevels.join(', ') || '—'} · {s.instalments.length} instalments · {inr(s.total)} a year · {s.studentsBilled} students billed
                </span>
              </span>
              {canWrite && (
                <span className="flex gap-2">
                  <button className={ru.btnGhost} onClick={() => setEditing(s)}>
                    Edit
                  </button>
                  <button className={ru.btnPrimary} onClick={() => apply(s)}>
                    Bill students
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StructureEditor({ heads, initial, onCancel, onSaved }: { heads: FeeHead[]; initial: Partial<Structure>; onCancel: () => void; onSaved: () => void }) {
  const [s, setS] = useState({
    name: initial.name || '',
    academicYear: initial.academicYear || currentAcademicYear(),
    classLevels: (initial.classLevels || []).join(', '),
    appliesTo: initial.appliesTo || 'all',
    instalments: (initial.instalments || []).map((i) => ({
      ...i,
      dueDate: String(i.dueDate || '').slice(0, 10),
      lines: heads.map((h) => ({ feeHeadId: h._id, amount: toRupees(i.lines.find((l) => l.feeHeadId === h._id)?.amount || 0) })),
    })),
    lateFee: { ...(initial.lateFee || { mode: 'none', amount: 0, graceDays: 0, cap: 0 }) } as LateFee,
  });
  const [error, setError] = useState('');
  const setInst = (n: number, patch: Partial<(typeof s.instalments)[number]>) => setS({ ...s, instalments: s.instalments.map((i, k) => (k === n ? { ...i, ...patch } : i)) });
  const total = s.instalments.reduce((a, i) => a + i.lines.reduce((b, l) => b + toPaise(l.amount || 0), 0), 0);
  const save = async () => {
    setError('');
    const body = {
      name: s.name,
      academicYear: s.academicYear,
      classLevels: s.classLevels.split(',').map((x) => x.trim()).filter(Boolean),
      appliesTo: s.appliesTo as Structure['appliesTo'],
      instalments: s.instalments.map((i) => ({ _id: i._id, label: i.label, dueDate: i.dueDate, lines: i.lines.map((l) => ({ feeHeadId: l.feeHeadId, amount: toPaise(l.amount || 0) })) })),
      lateFee: s.lateFee,
    };
    try {
      if (initial._id) await feesApi.updateStructure(initial._id, body);
      else await feesApi.createStructure(body);
      onSaved();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the structure'));
    }
  };
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      <div className="grid gap-3 sm:grid-cols-4">
        <label className={`${ru.label} sm:col-span-2`}>
          Name
          <input aria-label="Structure name" className={ru.input} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} />
        </label>
        <label className={ru.label}>
          Year
          <input aria-label="Structure year" className={ru.input} value={s.academicYear} onChange={(e) => setS({ ...s, academicYear: e.target.value })} />
        </label>
        <label className={ru.label}>
          Classes (comma separated)
          <input aria-label="Classes" className={ru.input} placeholder="1, 2, 3" value={s.classLevels} onChange={(e) => setS({ ...s, classLevels: e.target.value })} />
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500">
              <th className="p-1">Instalment</th>
              <th className="p-1">Due</th>
              {heads.map((h) => (
                <th key={h._id} className="p-1">
                  {h.name} (₹)
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {s.instalments.map((i, n) => (
              <tr key={n}>
                <td className="p-1">
                  <input aria-label={`Instalment ${n + 1} name`} className={`${ru.field} w-full`} placeholder={`Term ${n + 1}`} value={i.label} onChange={(e) => setInst(n, { label: e.target.value })} />
                </td>
                <td className="p-1">
                  <input aria-label={`Instalment ${n + 1} due`} type="date" className={`${ru.field} w-full`} value={i.dueDate} onChange={(e) => setInst(n, { dueDate: e.target.value })} />
                </td>
                {i.lines.map((l, k) => (
                  <td key={l.feeHeadId} className="p-1">
                    <input
                      aria-label={`Instalment ${n + 1} ${heads[k]?.name}`}
                      inputMode="decimal"
                      className={`${ru.field} w-28`}
                      value={l.amount}
                      onChange={(e) => setInst(n, { lines: i.lines.map((x, j) => (j === k ? { ...x, amount: e.target.value } : x)) })}
                    />
                  </td>
                ))}
                <td className="p-1">
                  {s.instalments.length > 1 && !i._id && (
                    <button className={ru.btnGhost} onClick={() => setS({ ...s, instalments: s.instalments.filter((_, k) => k !== n) })}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        className={ru.btnGhost}
        onClick={() => setS({ ...s, instalments: [...s.instalments, { label: '', dueDate: '', lines: heads.map((h) => ({ feeHeadId: h._id, amount: '0' })) }] })}
      >
        + Add instalment
      </button>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className={ru.label}>
          Late fee
          <select aria-label="Late fee" className={ru.select} value={s.lateFee.mode} onChange={(e) => setS({ ...s, lateFee: { ...s.lateFee, mode: e.target.value as LateFee['mode'] } })}>
            <option value="none">None</option>
            <option value="flat">One-time amount</option>
            <option value="per_day">Per day late</option>
          </select>
        </label>
        {s.lateFee.mode !== 'none' && (
          <>
            <label className={ru.label}>
              Amount (₹)
              <input aria-label="Late fee amount" className={ru.input} value={toRupees(s.lateFee.amount)} onChange={(e) => setS({ ...s, lateFee: { ...s.lateFee, amount: toPaise(e.target.value || 0) } })} />
            </label>
            <label className={ru.label}>
              Grace days
              <input aria-label="Grace days" className={ru.input} value={s.lateFee.graceDays} onChange={(e) => setS({ ...s, lateFee: { ...s.lateFee, graceDays: Number(e.target.value) || 0 } })} />
            </label>
            <label className={ru.label}>
              Most it can be (₹, 0 = no limit)
              <input aria-label="Late fee cap" className={ru.input} value={toRupees(s.lateFee.cap)} onChange={(e) => setS({ ...s, lateFee: { ...s.lateFee, cap: toPaise(e.target.value || 0) } })} />
            </label>
          </>
        )}
      </div>
      <div className="flex items-center justify-between">
        <span className={ru.muted}>Total for the year: {inr(total)} (before GST and concessions)</span>
        <span className="flex gap-2">
          <button className={ru.btnGhost} onClick={onCancel}>
            Cancel
          </button>
          <button className={ru.btnPrimary} onClick={save} disabled={!s.name.trim()}>
            Save structure
          </button>
        </span>
      </div>
    </div>
  );
}

function Siblings({ canWrite }: { canWrite: boolean }) {
  const [groups, setGroups] = useState<StudentLite[][] | null>(null);
  const [percent, setPercent] = useState('10');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const load = () =>
    feesApi
      .siblings()
      .then((r) => setGroups(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load siblings')));
  return (
    <section className={ru.card}>
      <div className={ru.cardHead}>
        <div className={ru.cardTitle}>Sibling discount</div>
        <button className={ru.cardAction} onClick={load}>
          Find siblings
        </button>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      {groups && (
        <>
          <p className={ru.muted}>
            {groups.length} families with more than one child. The eldest pays in full; the others get the discount.
          </p>
          <ul className="mt-2 max-h-48 overflow-y-auto text-sm">
            {groups.map((g) => (
              <li key={g[0]._id}>
                {g.map((s, i) => `${nameOf(s)} (${classOf(s)})${i === 0 ? '' : ' *'}`).join(', ')}
              </li>
            ))}
          </ul>
          {canWrite && groups.length > 0 && (
            <div className="mt-3 flex items-end gap-2">
              <label className={ru.label}>
                Discount %
                <input aria-label="Sibling percent" className={`${ru.field} mt-1.5 w-24`} value={percent} onChange={(e) => setPercent(e.target.value)} />
              </label>
              <button
                className={ru.btnSecondary}
                onClick={async () => {
                  try {
                    const r = await feesApi.applySiblings({ academicYear: currentAcademicYear(), percent: Number(percent) });
                    setMsg(`Sibling discount given to ${r.data.added} students.`);
                  } catch (err) {
                    setError(errorMessage(err, 'Could not apply'));
                  }
                }}
              >
                Give sibling discount for {currentAcademicYear()}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function SettingsForm({ canWrite }: { canWrite: boolean }) {
  const [s, setS] = useState<Settings | null>(null);
  const [hold, setHold] = useState('0');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    feesApi
      .settings()
      .then((r) => (setS(r.data), setHold(toRupees(r.data.holdThreshold || 0))))
      .catch((err) => setError(errorMessage(err, 'Could not load settings')));
  }, []);
  if (!s) return error ? <div className={ru.alertError}>{error}</div> : null;
  const field = (k: keyof Settings, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={ru.label}>
      {label}
      <input aria-label={label} className={ru.input} disabled={!canWrite} value={String(s[k] ?? '')} onChange={(e) => setS({ ...s, [k]: e.target.value })} {...extra} />
    </label>
  );
  const save = async () => {
    setError('');
    setMsg('');
    try {
      const r = await feesApi.saveSettings({ ...s, holdThreshold: toPaise(hold || 0) });
      setS(r.data);
      setHold(toRupees(r.data.holdThreshold || 0));
      setMsg('Saved.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <section className={ru.card}>
      <div className={ru.cardTitle}>Receipts, GST and accounts</div>
      {error && <div className={`${ru.alertError} mt-2`}>{error}</div>}
      {msg && <div className={`${ru.alertOk} mt-2`}>{msg}</div>}
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {field('legalName', 'Name on receipts')}
        {field('gstin', 'GSTIN (if registered)')}
        {field('address', 'Address')}
        {field('pan', 'PAN')}
        {field('receiptPrefix', 'Receipt number prefix')}
        {field('receiptFooter', 'Receipt footer note')}
        {field('cashLedger', 'Tally cash ledger')}
        {field('bankLedger', 'Tally bank ledger')}
        <label className={ru.label}>
          Hold certificates when overdue is more than (₹, 0 = never)
          <input
            aria-label="Hold threshold"
            className={ru.input}
            disabled={!canWrite}
            value={hold}
            onChange={(e) => setHold(e.target.value)}
          />
        </label>
      </div>
      {canWrite && (
        <div className="mt-3 flex justify-end">
          <button className={ru.btnPrimary} onClick={save}>
            Save settings
          </button>
        </div>
      )}
    </section>
  );
}

export default FeesSetup;
