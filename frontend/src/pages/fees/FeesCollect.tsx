import { localDay } from '../../utils/localDateTime';
import React, { useCallback, useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { currentAcademicYear } from '../registrar/timetableApi';
import { CONCESSION_TYPES, FeeHead, Ledger, MODES, Receipt, StudentLite, classOf, dateIn, feesApi, inr, nameOf, toPaise } from './feesApi';
import { ReceiptView } from './ReceiptView';
import { words } from '../../utils/plainText';

const todayIso = () => localDay();

/** The counter: find a student, see what they owe, take a payment, print the receipt. */
export function FeesCollect({ canWrite, isAdmin, initialStudentId, embedded = false }: { canWrite: boolean; isAdmin: boolean; initialStudentId?: string; /** On the student's own page: no search box, and the name is already above. */ embedded?: boolean }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<StudentLite[]>([]);
  const [studentId, setStudentId] = useState(initialStudentId || '');
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [heads, setHeads] = useState<FeeHead[]>([]);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => {
      feesApi
        .students(q.trim())
        .then((r) => setFound(r.data))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    feesApi
      .heads()
      .then((r) => setHeads(r.data))
      .catch(() => setHeads([]));
  }, []);

  const load = useCallback(() => {
    if (!studentId) return;
    setError('');
    feesApi
      .ledger(studentId)
      .then((r) => setLedger(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load this student')));
  }, [studentId]);
  useEffect(load, [load]);

  if (receipt) {
    return (
      <div className="space-y-3">
        <div className="flex gap-2 print:hidden">
          <button className={ru.btnPrimary} onClick={() => window.print()}>
            Print receipt
          </button>
          <button className={ru.btnSecondary} onClick={() => (setReceipt(null), load())}>
            Back to {nameOf(ledger?.student)}
          </button>
        </div>
        <ReceiptView r={receipt} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!embedded && <div className="relative max-w-md">
        <input aria-label="Find student" className={ru.input} placeholder="Name, admission number, or class like 6-A" value={q} onChange={(e) => setQ(e.target.value)} />
        {found.length > 0 && (
          <ul className="absolute z-10 mt-1 w-full rounded-lg border border-slate-200 bg-white text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
            {found.map((s) => (
              <li key={s._id}>
                <button
                  className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                  onClick={() => {
                    setStudentId(s._id);
                    setQ('');
                    setFound([]);
                  }}
                >
                  {nameOf(s)} <span className={ru.muted}>· {s.admissionNumber} · {classOf(s)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>}
      {error && <div className={ru.alertError}>{error}</div>}
      {ledger && (
        <>
          <div className={ru.card}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              {embedded ? (
                <h3 className={ru.cardTitle}>Fees</h3>
              ) : (
                <div>
                  <div className="text-lg font-semibold">{nameOf(ledger.student)}</div>
                  <div className={ru.muted}>
                    Adm. {ledger.student.admissionNumber} · Class {classOf(ledger.student)}
                  </div>
                </div>
              )}
              {ledger.hold?.onHold && <span className={ru.pillWarn}>Fee hold: certificates and report cards held</span>}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Billed', ledger.summary.billed],
                ['Paid', ledger.summary.paid],
                ['Balance', ledger.summary.balance],
                ['Overdue', ledger.summary.overdue + ledger.summary.lateFeeDue],
              ].map(([l, v]) => (
                <div key={l as string}>
                  <div className={ru.kpiLabel}>{l}</div>
                  <div className="text-lg font-semibold">{inr(v as number)}</div>
                </div>
              ))}
            </div>
          </div>
          <Bills ledger={ledger} isAdmin={isAdmin} onChanged={load} />
          {canWrite && ledger.summary.balance + ledger.summary.lateFeeDue > 0 && <CollectForm key={`${ledger.summary.balance}-${ledger.summary.lateFeeDue}`} ledger={ledger} onDone={(r) => setReceipt(r)} />}
          <Receipts ledger={ledger} canWrite={canWrite} onOpen={(id) => feesApi.receipt(id).then((r) => setReceipt(r.data))} onChanged={load} />
          {canWrite && <StudentExtras ledger={ledger} heads={heads} isAdmin={isAdmin} onChanged={load} />}
        </>
      )}
    </div>
  );
}

function Bills({ ledger, isAdmin, onChanged }: { ledger: Ledger; isAdmin: boolean; onChanged: () => void }) {
  const [error, setError] = useState('');
  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Could not do that'));
    }
  };
  return (
    <div className={ru.card}>
      <div className={ru.cardTitle}>Bills</div>
      {error && <div className={`${ru.alertError} mt-2`}>{error}</div>}
      {!ledger.bills.length && <p className={ru.muted}>No bills yet.</p>}
      <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {ledger.bills.map((b) => (
          <li key={b._id} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-medium">{b.label}</span>
                <span className={`${ru.muted} ml-2 text-xs`}>due {dateIn(b.dueDate)}</span>
              </span>
              <span className="flex items-center gap-2">
                <span>{inr(b.total)}</span>
                <span className={b.status === 'paid' ? ru.pillOk : b.overdue ? ru.pillWarn : b.status === 'cancelled' || b.status === 'waived' ? ru.pillOff : ru.pill}>
                  {b.status === 'paid' ? 'Paid' : b.status === 'cancelled' ? 'Cancelled' : b.status === 'waived' ? 'Waived' : `${inr(b.balance)} due`}
                </span>
              </span>
            </div>
            <div className={`${ru.muted} text-xs`}>
              {b.lines.map((l) => `${l.name} ${inr(l.amount)}${l.concession ? ` − ${inr(l.concession)}` : ''}${l.gst ? ` + GST ${inr(l.gst)}` : ''}`).join(' · ')}
              {b.lateFeeDue > 0 && <span className="ml-2 text-amber-700">Late fee {inr(b.lateFeeDue)}</span>}
            </div>
            {isAdmin && ['open', 'partial'].includes(b.status) && (
              <div className="mt-1 flex gap-3 text-xs">
                {b.lateFeeDue > 0 && (
                  <button className={ru.cardAction} onClick={() => { const reason = window.prompt('Why waive the late fee?'); if (reason) void act(() => feesApi.waive(b._id, { lateFeeOnly: true, reason })); }}>
                    Waive late fee
                  </button>
                )}
                <button className={ru.cardAction} onClick={() => { const reason = window.prompt(`Waive the remaining ${inr(b.balance)}? Give a reason.`); if (reason) void act(() => feesApi.waive(b._id, { reason })); }}>
                  Waive balance
                </button>
                {b.paid === 0 && (
                  <button className={ru.cardAction} onClick={() => { const reason = window.prompt('Why cancel this bill?'); if (reason) void act(() => feesApi.cancelBill(b._id, reason)); }}>
                    Cancel bill
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CollectForm({ ledger, onDone }: { ledger: Ledger; onDone: (r: Receipt) => void }) {
  const open = ledger.bills.filter((b) => ['open', 'partial'].includes(b.status));
  const [chosen, setChosen] = useState<string[]>(open.filter((b) => b.overdue || new Date(b.dueDate) <= new Date()).map((b) => b._id));
  const dueFor = (ids: string[]) => open.filter((b) => ids.includes(b._id)).reduce((a, b) => a + b.balance + b.lateFeeDue, 0);
  const [amount, setAmount] = useState(String(dueFor(chosen) / 100 || ''));
  const [mode, setMode] = useState('cash');
  const [reference, setReference] = useState('');
  const [bank, setBank] = useState('');
  const [payerName, setPayerName] = useState('');
  const [paidOn, setPaidOn] = useState(todayIso());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    setChosen(next);
    setAmount(String(dueFor(next) / 100));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await feesApi.collect({ studentId: ledger.student._id, amount: toPaise(amount), mode, reference, bank, payerName, paidOn, demandIds: chosen.length ? chosen : undefined });
      onDone(r.data);
    } catch (err) {
      setError(errorMessage(err, 'Could not record the payment'));
    } finally {
      setBusy(false);
    }
  };
  const needsRef = ['cheque', 'dd', 'upi', 'card', 'bank_transfer'].includes(mode);
  return (
    <form className={ru.card} onSubmit={submit}>
      <div className={ru.cardTitle}>Take a payment</div>
      {error && <div className={`${ru.alertError} mt-2`}>{error}</div>}
      <div className="mt-2 space-y-1 text-sm">
        {open.map((b) => (
          <label key={b._id} className="flex items-center gap-2">
            <input type="checkbox" checked={chosen.includes(b._id)} onChange={() => toggle(b._id)} />
            {b.label} · {inr(b.balance)}
            {b.lateFeeDue > 0 && <span className="text-xs text-amber-700">+ late fee {inr(b.lateFeeDue)}</span>}
          </label>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className={ru.label}>
          Amount (₹)
          <input aria-label="Amount" inputMode="decimal" className={ru.input} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className={ru.label}>
          Paid by
          <select aria-label="Mode" className={ru.select} value={mode} onChange={(e) => setMode(e.target.value)}>
            {Object.entries(MODES)
              .filter(([k]) => k !== 'online')
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
        </label>
        <label className={ru.label}>
          Date
          <input aria-label="Paid on" type="date" max={todayIso()} className={ru.input} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
        {needsRef && (
          <label className={ru.label}>
            {mode === 'cheque' ? 'Cheque number' : mode === 'dd' ? 'DD number' : 'Transaction reference'}
            <input aria-label="Reference" className={ru.input} value={reference} onChange={(e) => setReference(e.target.value)} />
          </label>
        )}
        {['cheque', 'dd'].includes(mode) && (
          <label className={ru.label}>
            Bank
            <input aria-label="Bank" className={ru.input} value={bank} onChange={(e) => setBank(e.target.value)} />
          </label>
        )}
        <label className={ru.label}>
          Payer name
          <input aria-label="Payer name" className={ru.input} value={payerName} onChange={(e) => setPayerName(e.target.value)} />
        </label>
      </div>
      <div className="mt-3 flex justify-end">
        <button className={ru.btnPrimary} type="submit" disabled={busy || !(Number(amount) > 0)}>
          {busy ? 'Saving…' : `Record ${Number(amount) > 0 ? inr(toPaise(amount)) : 'payment'}`}
        </button>
      </div>
    </form>
  );
}

function Receipts({ ledger, canWrite, onOpen, onChanged }: { ledger: Ledger; canWrite: boolean; onOpen: (id: string) => void; onChanged: () => void }) {
  const [error, setError] = useState('');
  const voidIt = async (id: string, status: 'cancelled' | 'bounced') => {
    const reason = window.prompt(status === 'bounced' ? 'Why did the cheque bounce?' : 'Why cancel this receipt?');
    if (!reason) return;
    try {
      await feesApi.voidPayment(id, status, reason);
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Could not do that'));
    }
  };
  if (!ledger.payments.length) return null;
  return (
    <div className={ru.card}>
      <div className={ru.cardTitle}>Receipts</div>
      {error && <div className={`${ru.alertError} mt-2`}>{error}</div>}
      <ul className="mt-2 divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {ledger.payments
          .slice()
          .reverse()
          .map((p) => (
            <li key={p._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <button className={ru.link} onClick={() => onOpen(p._id)}>
                {p.receiptNumber}
              </button>
              <span className={ru.muted}>
                {dateIn(p.paidOn)} · {MODES[p.mode] || p.mode}
                {p.reference ? ` ${p.reference}` : ''}
              </span>
              <span className="flex items-center gap-2">
                {inr(p.amount)}
                {p.status !== 'valid' ? (
                  <span className={ru.pillOff}>{words(p.status)}</span>
                ) : (
                  canWrite && (
                    <>
                      {['cheque', 'dd'].includes(p.mode) && (
                        <button className={ru.cardAction} onClick={() => voidIt(p._id, 'bounced')}>
                          Bounced
                        </button>
                      )}
                      <button className={ru.cardAction} onClick={() => voidIt(p._id, 'cancelled')}>
                        Cancel
                      </button>
                    </>
                  )
                )}
              </span>
            </li>
          ))}
      </ul>
    </div>
  );
}

function StudentExtras({ ledger, heads, isAdmin, onChanged }: { ledger: Ledger; heads: FeeHead[]; isAdmin: boolean; onChanged: () => void }) {
  const [error, setError] = useState('');
  const [con, setCon] = useState({ type: 'scholarship', mode: 'percent' as 'percent' | 'amount', value: '', reason: '', academicYear: currentAcademicYear(), feeHeadIds: [] as string[] });
  const [charge, setCharge] = useState({ feeHeadId: '', amount: '', label: '' });
  const run = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {error && <div className={`${ru.alertError} md:col-span-2`}>{error}</div>}
      <div className={ru.card}>
        <div className={ru.cardTitle}>Concessions</div>
        <ul className="mt-2 space-y-1 text-sm">
          {!ledger.concessions.length && <li className={ru.muted}>None.</li>}
          {ledger.concessions.map((c) => (
            <li key={c._id} className="flex justify-between gap-2">
              <span className={c.active ? '' : 'line-through opacity-60'}>
                {CONCESSION_TYPES[c.type] || c.type} · {c.mode === 'percent' ? `${c.value}%` : inr(c.value)} · {c.academicYear}
              </span>
              {c.active && (
                <button className={ru.cardAction} onClick={() => run(() => feesApi.endConcession(c._id))}>
                  End
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <select aria-label="Concession type" className={ru.select} value={con.type} onChange={(e) => setCon({ ...con, type: e.target.value })}>
            {Object.entries(CONCESSION_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select aria-label="Concession mode" className={ru.select} value={con.mode} onChange={(e) => setCon({ ...con, mode: e.target.value as 'percent' | 'amount' })}>
            <option value="percent">Percent</option>
            <option value="amount">Fixed ₹ for the year</option>
          </select>
          <input aria-label="Concession value" className={ru.input} placeholder={con.mode === 'percent' ? '%' : '₹'} value={con.value} onChange={(e) => setCon({ ...con, value: e.target.value })} />
          <select aria-label="Concession head" className={ru.select} value={con.feeHeadIds[0] || ''} onChange={(e) => setCon({ ...con, feeHeadIds: e.target.value ? [e.target.value] : [] })}>
            <option value="">All fee heads</option>
            {heads.map((h) => (
              <option key={h._id} value={h._id}>
                {h.name}
              </option>
            ))}
          </select>
          <input aria-label="Concession reason" className={`${ru.input} col-span-2`} placeholder="Reason" value={con.reason} onChange={(e) => setCon({ ...con, reason: e.target.value })} />
        </div>
        <button
          className={`${ru.btnSecondary} mt-2`}
          disabled={!(Number(con.value) > 0)}
          onClick={() =>
            run(() =>
              feesApi.addConcession({
                studentId: ledger.student._id,
                academicYear: con.academicYear,
                type: con.type,
                mode: con.mode,
                value: con.mode === 'percent' ? Number(con.value) : toPaise(con.value),
                feeHeadIds: con.feeHeadIds,
                reason: con.reason,
              })
            )
          }
        >
          Add concession
        </button>
      </div>
      <div className={ru.card}>
        <div className={ru.cardTitle}>One-off charge</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <select aria-label="Charge head" className={ru.select} value={charge.feeHeadId} onChange={(e) => setCharge({ ...charge, feeHeadId: e.target.value })}>
            <option value="">Fee head…</option>
            {heads.map((h) => (
              <option key={h._id} value={h._id}>
                {h.name}
              </option>
            ))}
          </select>
          <input aria-label="Charge amount" className={ru.input} placeholder="₹" value={charge.amount} onChange={(e) => setCharge({ ...charge, amount: e.target.value })} />
          <input aria-label="Charge label" className={`${ru.input} col-span-2`} placeholder="What for (e.g. Lost ID card)" value={charge.label} onChange={(e) => setCharge({ ...charge, label: e.target.value })} />
        </div>
        <button
          className={`${ru.btnSecondary} mt-2`}
          disabled={!charge.feeHeadId || !(Number(charge.amount) > 0)}
          onClick={() => run(async () => (await feesApi.addCharge({ studentId: ledger.student._id, feeHeadId: charge.feeHeadId, amount: toPaise(charge.amount), label: charge.label || undefined }), setCharge({ feeHeadId: '', amount: '', label: '' })))}
        >
          Add charge
        </button>
        {isAdmin && ledger.hold && (
          <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className={ru.cardTitle}>Fee hold</div>
            <p className={`${ru.muted} text-xs`}>
              {ledger.hold.onHold ? 'On hold.' : 'Not on hold.'} Overdue {inr(ledger.hold.overdue)}
              {ledger.hold.threshold ? `, automatic hold above ${inr(ledger.hold.threshold)}` : ''}.
              {ledger.hold.override ? ` ${words(ledger.hold.override.action)} by hand: ${ledger.hold.override.reason}` : ''}
            </p>
            <div className="mt-2 flex gap-2">
              {!ledger.hold.onHold && (
                <button className={ru.btnSecondary} onClick={() => { const reason = window.prompt('Reason for the hold?'); if (reason) void run(() => feesApi.setHold(ledger.student._id, { action: 'hold', reason })); }}>
                  Put on hold
                </button>
              )}
              {ledger.hold.onHold && (
                <button className={ru.btnSecondary} onClick={() => { const reason = window.prompt('Reason for releasing the hold?'); if (reason) void run(() => feesApi.setHold(ledger.student._id, { action: 'release', reason })); }}>
                  Release hold
                </button>
              )}
              {ledger.hold.override && (
                <button className={ru.btnGhost} onClick={() => run(() => feesApi.setHold(ledger.student._id, { action: 'clear' }))}>
                  Back to automatic
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default FeesCollect;
