import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from '../registrar/registrarUi';
import { downloadCsv } from '../registrar/registrarApi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { AccountType, AuditChecks, BooksSettings, Expense, LedgerAccount, Rec, ReportRow, SOURCE_TEXT, TYPE_TEXT, Voucher, booksApi, fyOf, inr, iso, rupees, toPaise, today } from './hrApi';
import { dayText } from '../../utils/plainText';

type Tab = 'accounts' | 'vouchers' | 'bills' | 'bank' | 'reports' | 'budget' | 'settings';
const fyStart = () => `${fyOf().slice(0, 4)}-04-01`;
const small = ru.field;

/** The school's books, for the accountant and the school admin. */
export function BooksDesk() {
  const { user } = useAuth();
  const isAdmin = String(user?.role || '') === 'admin';
  const [tab, setTab] = useState<Tab>('accounts');
  const [chart, setChart] = useState<LedgerAccount[]>([]);
  const [error, setError] = useState('');
  const loadChart = useCallback(() => {
    booksApi
      .chart(true)
      .then((r) => setChart(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the books')));
  }, []);
  useEffect(loadChart, [loadChart]);
  const tabs: [Tab, string, boolean][] = [
    ['accounts', 'Accounts', true],
    ['vouchers', 'Vouchers', true],
    ['bills', 'Bills', true],
    ['bank', 'Bank', true],
    ['reports', 'Reports', true],
    ['budget', 'Budget', true],
    ['settings', 'Settings', true],
  ];
  return (
    <div className={ru.page}>
      <div>
        <h1 className={ru.title}>Accounts</h1>
        <p className={ru.subtitle}>Double-entry books. Fee receipts, payroll and bills go in on their own; you add anything else as a voucher.</p>
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      <div className={ru.tabRow} role="tablist">
        {tabs
          .filter((t) => t[2])
          .map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => (setTab(id), loadChart())}>
              {label}
            </button>
          ))}
      </div>
      {tab === 'accounts' && <Accounts chart={chart} onChange={loadChart} />}
      {tab === 'vouchers' && <Vouchers chart={chart} isAdmin={isAdmin} />}
      {tab === 'bills' && <Bills chart={chart} />}
      {tab === 'bank' && <Bank chart={chart} />}
      {tab === 'reports' && <Reports chart={chart} />}
      {tab === 'budget' && <Budget chart={chart} isAdmin={isAdmin} />}
      {tab === 'settings' && <BookSettings isAdmin={isAdmin} />}
    </div>
  );
}

function AccountPicker({ chart, value, onChange, types, label }: { chart: LedgerAccount[]; value: string; onChange: (v: string) => void; types?: AccountType[]; label: string }) {
  return (
    <select aria-label={label} className={`${small} min-w-[12rem] flex-1`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{label}</option>
      {chart
        .filter((a) => a.active && (!types || types.includes(a.type)))
        .map((a) => (
          <option key={a._id} value={a._id}>
            {a.code} {a.name}
          </option>
        ))}
    </select>
  );
}

function Accounts({ chart, onChange }: { chart: LedgerAccount[]; onChange: () => void }) {
  const [open, setOpen] = useState<LedgerAccount | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', type: 'expense' as AccountType, group: '', isBank: false, opening: '' });
  const [error, setError] = useState('');
  if (open) return <Ledger account={open} onBack={() => setOpen(null)} />;
  const groups: AccountType[] = ['asset', 'liability', 'equity', 'income', 'expense'];
  const add = () =>
    booksApi
      .saveAccount({ code: form.code, name: form.name, type: form.type, group: form.group, isBank: form.isBank, openingBalance: form.opening ? toPaise(form.opening) * (['asset', 'expense'].includes(form.type) ? 1 : -1) : 0 })
      .then(() => (setAdding(false), onChange()))
      .catch((err) => setError(errorMessage(err, 'Could not add')));
  return (
    <div className="space-y-4">
      {error && <div className={ru.alertError}>{error}</div>}
      <button className={ru.btnSecondary} onClick={() => setAdding(!adding)}>
        + Add an account
      </button>
      {adding && (
        <div className={`${ru.card} flex flex-wrap items-center gap-2`}>
          <input aria-label="Code" placeholder="Code" className={`${small} w-28`} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          <input aria-label="Account name" placeholder="Name" className={`${small} min-w-[12rem] flex-1`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <select aria-label="Type" className={small} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as AccountType })}>
            {groups.map((g) => (
              <option key={g} value={g}>
                {TYPE_TEXT[g]}
              </option>
            ))}
          </select>
          <input aria-label="Group" placeholder="Group" className={`${small} min-w-[8rem]`} value={form.group} onChange={(e) => setForm({ ...form, group: e.target.value })} />
          <input aria-label="Opening balance" placeholder="Opening balance ₹" className={`${small} min-w-[11rem]`} value={form.opening} onChange={(e) => setForm({ ...form, opening: e.target.value })} />
          {form.type === 'asset' && (
            <label className="text-sm">
              <input type="checkbox" checked={form.isBank} onChange={(e) => setForm({ ...form, isBank: e.target.checked })} /> Bank account
            </label>
          )}
          <button className={ru.btnPrimary} onClick={() => void add()}>
            Add
          </button>
        </div>
      )}
      {groups.map((g) => (
        <div key={g} className={ru.card}>
          <h2 className={ru.sectionTitle}>{TYPE_TEXT[g]}</h2>
          <div className={ru.list}>
            {chart
              .filter((a) => a.type === g)
              .map((a) => (
                <button key={a._id} className={`${ru.listItem} flex w-full justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800`} onClick={() => setOpen(a)}>
                  <span>
                    <span className={ru.muted}>{a.code}</span> {a.name} {a.group && <span className={ru.muted}>· {a.group}</span>}
                  </span>
                  <span className={a.balance && a.balance < 0 ? 'text-red-700' : ''}>{inr(a.balance || 0)}</span>
                </button>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Ledger({ account, onBack }: { account: LedgerAccount; onBack: () => void }) {
  const [from, setFrom] = useState(fyStart());
  const [to, setTo] = useState(today());
  const [data, setData] = useState<Awaited<ReturnType<typeof booksApi.ledger>>['data'] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    booksApi
      .ledger(account._id, from, to)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the ledger')));
  }, [account._id, from, to]);
  return (
    <div className="space-y-3">
      <button className={ru.backLink} onClick={onBack}>
        ← All accounts
      </button>
      {error && <div className={ru.alertError}>{error}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className={ru.cardTitle}>
          {account.code} {account.name}
        </h2>
        <input aria-label="From" type="date" className={small} value={from} onChange={(e) => setFrom(e.target.value)} />
        <input aria-label="To" type="date" className={small} value={to} onChange={(e) => setTo(e.target.value)} />
        <button
          className={ru.btnSecondary}
          onClick={() =>
            booksApi
              .csv('ledger', { accountId: account._id, from, to })
              .then((t) => downloadCsv(`ledger-${account.code}.csv`, t))
              .catch((err) => setError(errorMessage(err, 'Could not download')))
          }
        >
          Download
        </button>
      </div>
      {data && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="py-1">Date</th>
              <th>Voucher</th>
              <th>Narration</th>
              <th>Against</th>
              <th className="text-right">Debit</th>
              <th className="text-right">Credit</th>
              <th className="text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={6} className="py-1 font-medium">
                Opening balance
              </td>
              <td className="text-right">{inr(data.opening)}</td>
            </tr>
            {data.rows.map((r, i) => (
              <tr key={i} className={`border-t border-slate-100 dark:border-slate-800 ${r.reversed ? 'text-slate-400' : ''}`}>
                <td className="py-1">{dayText(r.date)}</td>
                <td>{r.number}</td>
                <td>{r.narration}</td>
                <td>{r.against}</td>
                <td className="text-right">{r.debit ? inr(r.debit) : ''}</td>
                <td className="text-right">{r.credit ? inr(r.credit) : ''}</td>
                <td className="text-right">{inr(r.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

type DraftLine = { accountId: string; debit: string; credit: string; note: string };

function Vouchers({ chart, isAdmin }: { chart: LedgerAccount[]; isAdmin: boolean }) {
  const [rows, setRows] = useState<Voucher[]>([]);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const names = useMemo(() => new Map(chart.map((a) => [a._id, `${a.code} ${a.name}`])), [chart]);
  const load = useCallback(() => {
    booksApi
      .vouchers({ q: q || undefined })
      .then((r) => setRows(r.data.rows))
      .catch((err) => setError(errorMessage(err, 'Could not load vouchers')));
  }, [q]);
  useEffect(load, [load]);
  const reverse = (v: Voucher) => {
    const reason = window.prompt(`Why reverse ${v.number}?`);
    if (!reason) return;
    booksApi
      .reverse(v._id, reason)
      .then(load)
      .catch((err) => setError(errorMessage(err, 'Could not reverse')));
  };
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Search vouchers" placeholder="Search number or narration" className={`${small} min-w-[16rem] flex-1`} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={ru.btnPrimary} onClick={() => setAdding(!adding)}>
          New voucher
        </button>
      </div>
      {adding && <NewVoucher chart={chart} onDone={() => (setAdding(false), load())} />}
      <div className={ru.list}>
        {rows.length === 0 && <div className={ru.empty}>No vouchers yet.</div>}
        {rows.map((v) => (
          <div key={v._id} className={ru.listItem}>
            <div className="flex flex-wrap justify-between gap-2">
              <span>
                <span className="font-medium">{v.number}</span> · {dayText(v.date)} · {v.narration} <span className={ru.pill}>{SOURCE_TEXT[v.source?.type] || v.source?.type}</span>
                {v.reversedBy && <span className={`${ru.pillOff} ml-1`}>Reversed</span>}
                {v.reversalOf && <span className={`${ru.pillWarn} ml-1`}>Reversal</span>}
              </span>
              <span className="flex items-center gap-2">
                {inr(v.total)}
                {!v.reversedBy && !v.reversalOf && (['manual', 'opening', 'bank_statement'].includes(v.source?.type) || isAdmin) && (
                  <button className={ru.btnGhost} onClick={() => reverse(v)}>
                    Reverse
                  </button>
                )}
              </span>
            </div>
            <div className={`${ru.muted} mt-1 text-xs`}>
              {v.lines.map((l, i) => (
                <div key={i}>
                  {names.get(l.accountId) || ''} {l.debit ? `Dr ${inr(l.debit)}` : `Cr ${inr(l.credit)}`}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function NewVoucher({ chart, onDone }: { chart: LedgerAccount[]; onDone: () => void }) {
  const [date, setDate] = useState(today());
  const [kind, setKind] = useState('journal');
  const [narration, setNarration] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    { accountId: '', debit: '', credit: '', note: '' },
    { accountId: '', debit: '', credit: '', note: '' },
  ]);
  const [error, setError] = useState('');
  const dr = lines.reduce((s, l) => s + toPaise(l.debit), 0);
  const cr = lines.reduce((s, l) => s + toPaise(l.credit), 0);
  const save = () =>
    booksApi
      .createVoucher({ date, kind, narration, lines: lines.filter((l) => l.accountId).map((l) => ({ accountId: l.accountId, debit: toPaise(l.debit), credit: toPaise(l.credit), note: l.note })) })
      .then(onDone)
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  return (
    <div className={ru.card}>
      {error && <div className={ru.alertError}>{error}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Voucher date" type="date" className={small} value={date} onChange={(e) => setDate(e.target.value)} />
        <select aria-label="Voucher kind" className={small} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="journal">Journal</option>
          <option value="receipt">Receipt</option>
          <option value="payment">Payment</option>
          <option value="contra">Contra (cash and bank)</option>
        </select>
        <input aria-label="Narration" placeholder="Narration" className={`${small} flex-1`} value={narration} onChange={(e) => setNarration(e.target.value)} />
      </div>
      {lines.map((l, i) => {
        const up = (p: Partial<DraftLine>) => setLines(lines.map((x, j) => (j === i ? { ...x, ...p } : x)));
        return (
          <div key={i} className="mt-2 flex flex-wrap items-center gap-2">
            <AccountPicker chart={chart} value={l.accountId} onChange={(v) => up({ accountId: v })} label="Account" />
            <input aria-label="Debit" placeholder="Debit ₹" className={`${small} w-28`} value={l.debit} onChange={(e) => up({ debit: e.target.value, credit: '' })} />
            <input aria-label="Credit" placeholder="Credit ₹" className={`${small} w-28`} value={l.credit} onChange={(e) => up({ credit: e.target.value, debit: '' })} />
            <input aria-label="Line note" placeholder="Note" className={`${small} min-w-[8rem] flex-1`} value={l.note} onChange={(e) => up({ note: e.target.value })} />
          </div>
        );
      })}
      <button className={ru.btnGhost} onClick={() => setLines([...lines, { accountId: '', debit: '', credit: '', note: '' }])}>
        + Add a line
      </button>
      <p className={`mt-2 text-sm ${dr === cr && dr > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
        Debits {inr(dr)} · Credits {inr(cr)} {dr !== cr && `· difference ${inr(Math.abs(dr - cr))}`}
      </p>
      <button className={`${ru.btnPrimary} mt-2`} disabled={dr !== cr || dr === 0} onClick={() => void save()}>
        Save voucher
      </button>
    </div>
  );
}

function Bills({ chart }: { chart: LedgerAccount[] }) {
  const [data, setData] = useState<{ rows: Expense[]; total: number } | null>(null);
  const [form, setForm] = useState({ date: today(), vendor: '', vendorGstin: '', billNumber: '', accountId: '', amount: '', gstRate: '0', tds: '', mode: 'bank_transfer', reference: '', note: '', claimGst: false });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const names = useMemo(() => new Map(chart.map((a) => [a._id, a.name])), [chart]);
  const load = useCallback(() => {
    booksApi
      .expenses()
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load bills')));
  }, []);
  useEffect(load, [load]);
  const amount = toPaise(form.amount);
  const gst = Math.round((amount * Number(form.gstRate)) / 100);
  const save = () =>
    booksApi
      .createExpense({ ...form, amount, gstRate: Number(form.gstRate), tdsDeducted: toPaise(form.tds) })
      .then((r) => (setMsg(`Saved ${r.data.number}.`), setError(''), setForm({ ...form, vendor: '', vendorGstin: '', billNumber: '', amount: '', tds: '', reference: '', note: '' }), load()))
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  const cancel = (e: Expense) => {
    const reason = window.prompt(`Why cancel ${e.number}?`);
    if (reason)
      booksApi
        .cancelExpense(e._id, reason)
        .then(load)
        .catch((err) => setError(errorMessage(err, 'Could not cancel')));
  };
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>Record a bill paid</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Bill date" type="date" className={small} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          <input aria-label="Paid to" placeholder="Paid to" className={small} value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })} />
          <input aria-label="Their GSTIN" placeholder="Their GSTIN (if any)" className={small} value={form.vendorGstin} onChange={(e) => setForm({ ...form, vendorGstin: e.target.value })} />
          <input aria-label="Bill number" placeholder="Bill number" className={small} value={form.billNumber} onChange={(e) => setForm({ ...form, billNumber: e.target.value })} />
          <AccountPicker chart={chart.filter((a) => a.type === 'expense' || (a.type === 'asset' && !a.isBank && !['cash', 'gst_input'].includes(a.key)))} value={form.accountId} onChange={(v) => setForm({ ...form, accountId: v })} label="Expense head" />
          <input aria-label="Amount before GST" placeholder="Amount before GST ₹" className={small} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <select aria-label="GST rate" className={small} value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: e.target.value })}>
            {['0', '5', '12', '18', '28'].map((g) => (
              <option key={g} value={g}>
                GST {g}%
              </option>
            ))}
          </select>
          <input aria-label="TDS kept back" placeholder="TDS kept back ₹" className={small} value={form.tds} onChange={(e) => setForm({ ...form, tds: e.target.value })} />
          <select aria-label="Paid by" className={small} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
            <option value="bank_transfer">Bank transfer</option>
            <option value="cheque">Cheque</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="cash">Cash</option>
          </select>
          <input aria-label="Reference" placeholder="UTR or cheque number" className={small} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
          {gst > 0 && (
            <label className="text-sm">
              <input type="checkbox" checked={form.claimGst} onChange={(e) => setForm({ ...form, claimGst: e.target.checked })} /> GST can be claimed back (ask your CA)
            </label>
          )}
        </div>
        <p className={`${ru.muted} mt-2`}>
          Total {inr(amount + gst)}
          {gst ? ` (GST ${inr(gst)})` : ''}, paid {inr(amount + gst - toPaise(form.tds))}
        </p>
        <button className={`${ru.btnPrimary} mt-2`} disabled={!form.vendor || !form.accountId || !amount} onClick={() => void save()}>
          Save bill
        </button>
      </div>
      <div className={ru.list}>
        {data?.rows.length === 0 && <div className={ru.empty}>No bills yet.</div>}
        {data?.rows.map((e) => (
          <div key={e._id} className={`${ru.listItem} flex flex-wrap justify-between gap-2 ${e.status === 'cancelled' ? 'text-slate-400' : ''}`}>
            <span>
              <span className="font-medium">{e.number}</span> · {dayText(e.date)} · {e.vendor} · {names.get(e.accountId)}
              {e.billNumber && <span className={ru.muted}> · bill {e.billNumber}</span>}
            </span>
            <span className="flex items-center gap-2">
              {inr(e.amount + e.gst)}
              {e.status === 'posted' ? (
                <button className={ru.btnGhost} onClick={() => cancel(e)}>
                  Cancel
                </button>
              ) : (
                <span className={ru.pillOff}>Cancelled</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Bank({ chart }: { chart: LedgerAccount[] }) {
  const [bankId, setBankId] = useState('');
  const [rec, setRec] = useState<Rec | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [postTo, setPostTo] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    booksApi
      .bank(bankId || undefined)
      .then((r) => setRec(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the bank')));
  }, [bankId]);
  useEffect(load, [load]);
  const upload = async (file: File) => {
    if (!rec) return;
    try {
      const r = (await booksApi.importStatement(rec.bank._id, await file.text())).data;
      setMsg(`Added ${r.added} lines (${r.skipped} already there). Matched ${r.matched} to the books.${r.problems.length ? ` ${r.problems.join('; ')}` : ''}`);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not read the statement'));
    }
  };
  if (!rec) return error ? <div className={ru.alertError}>{error}</div> : null;
  const diff = rec.statementBalance === null ? null : rec.statementBalance - rec.bookBalance;
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className="flex flex-wrap items-center gap-2">
        {rec.banks.length > 1 && (
          <select aria-label="Bank account" className={small} value={rec.bank._id} onChange={(e) => setBankId(e.target.value)}>
            {rec.banks.map((b) => (
              <option key={b._id} value={b._id}>
                {b.code} {b.name}
              </option>
            ))}
          </select>
        )}
        <label className={ru.btnSecondary}>
          Upload bank statement (CSV)
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className={ru.kpi}>
          <div className={ru.kpiLabel}>In the books</div>
          <div className="mt-2 text-xl font-semibold">{inr(rec.bookBalance)}</div>
        </div>
        <div className={ru.kpi}>
          <div className={ru.kpiLabel}>Bank says{rec.statementDate ? ` (${dayText(rec.statementDate)})` : ''}</div>
          <div className="mt-2 text-xl font-semibold">{rec.statementBalance === null ? '–' : inr(rec.statementBalance)}</div>
        </div>
        <div className={ru.kpi}>
          <div className={ru.kpiLabel}>Difference</div>
          <div className={`mt-2 text-xl font-semibold ${diff ? 'text-amber-700' : 'text-emerald-700'}`}>{diff === null ? '–' : inr(diff)}</div>
        </div>
      </div>
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>On the statement, not in the books ({rec.unmatchedStatement.length})</h2>
        <div className={ru.list}>
          {rec.unmatchedStatement.length === 0 && <div className={ru.empty}>Everything on the statement is matched.</div>}
          {rec.unmatchedStatement.map((s) => (
            <div key={s._id} className={`${ru.listItem} flex flex-wrap items-center justify-between gap-2`}>
              <span>
                {dayText(s.date)} · {s.description} {s.reference && <span className={ru.muted}>({s.reference})</span>}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span className={s.amount < 0 ? 'text-red-700' : 'text-emerald-700'}>{inr(s.amount)}</span>
                <select aria-label="Match to" className={small} value="" onChange={(e) => e.target.value && booksApi.match(s._id, e.target.value).then(load).catch((err) => setError(errorMessage(err, 'Could not match')))}>
                  <option value="">Match to a book entry</option>
                  {rec.unmatchedBook
                    .filter((b) => b.amount === s.amount)
                    .map((b) => (
                      <option key={b.lineId} value={b.lineId}>
                        {dayText(b.date)} {b.number} {b.narration.slice(0, 40)}
                      </option>
                    ))}
                </select>
                <AccountPicker chart={chart.filter((a) => a._id !== rec.bank._id)} value={postTo[s._id] || ''} onChange={(v) => setPostTo({ ...postTo, [s._id]: v })} label="Or post it to" />
                <button
                  className={ru.btnGhost}
                  disabled={!postTo[s._id]}
                  onClick={() =>
                    booksApi
                      .postFromStatement(s._id, postTo[s._id])
                      .then(load)
                      .catch((err) => setError(errorMessage(err, 'Could not post')))
                  }
                >
                  Post
                </button>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className={ru.card}>
        <h2 className={ru.sectionTitle}>In the books, not on the statement yet ({rec.unmatchedBook.length})</h2>
        <p className={ru.muted}>Cheques not yet cleared and deposits in transit show here.</p>
        <div className={`${ru.list} mt-2`}>
          {rec.unmatchedBook.slice(0, 200).map((b) => (
            <div key={b.lineId} className={`${ru.listItem} flex justify-between`}>
              <span>
                {dayText(b.date)} · {b.number} · {b.narration}
              </span>
              <span>{inr(b.amount)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

type Report = 'tb' | 'ie' | 'bs' | 'day' | 'gst' | 'audit';

function Reports({ chart }: { chart: LedgerAccount[] }) {
  const [rep, setRep] = useState<Report>('ie');
  const [from, setFrom] = useState(fyStart());
  const [to, setTo] = useState(today());
  const [loaded, setLoaded] = useState<{ rep: Report; d: unknown } | null>(null);
  const data = loaded && loaded.rep === rep ? loaded.d : null;
  const [error, setError] = useState('');
  useEffect(() => {
    setLoaded(null);
    setError('');
    const p =
      rep === 'tb'
        ? booksApi.trialBalance(to)
        : rep === 'ie'
          ? booksApi.incomeExpenditure({ from, to })
          : rep === 'bs'
            ? booksApi.balanceSheet(to)
            : rep === 'day'
              ? booksApi.dayBook(to)
              : rep === 'gst'
                ? booksApi.gst(from, to)
                : booksApi.audit(from, to);
    p.then((r) => setLoaded({ rep, d: r.data })).catch((err) => setError(errorMessage(err, 'Could not load the report')));
  }, [rep, from, to]);
  const csvName: Partial<Record<Report, string>> = { tb: 'trial-balance', ie: 'income-expenditure', bs: 'balance-sheet', gst: 'gst-summary', day: 'vouchers' };
  const names = new Map(chart.map((a) => [a._id, `${a.code} ${a.name}`]));
  const rowsTable = (title: string, rows: ReportRow[], total: number) => (
    <div className={ru.card}>
      <h3 className={ru.sectionTitle}>{title}</h3>
      {rows.map((r) => (
        <div key={r.accountId} className="flex justify-between text-sm">
          <span>
            {r.name} {r.budget !== undefined && r.budget !== null && <span className={ru.muted}>(budget {inr(r.budget)})</span>}
          </span>
          <span>{inr(r.amount)}</span>
        </div>
      ))}
      <div className="mt-1 flex justify-between border-t pt-1 text-sm font-medium">
        <span>Total</span>
        <span>{inr(total)}</span>
      </div>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Report" className={small} value={rep} onChange={(e) => setRep(e.target.value as Report)}>
          <option value="ie">Income and expenditure</option>
          <option value="bs">Balance sheet</option>
          <option value="tb">Trial balance</option>
          <option value="day">Day book</option>
          <option value="gst">GST summary</option>
          <option value="audit">Audit checks</option>
        </select>
        {['ie', 'gst', 'audit'].includes(rep) && <input aria-label="From" type="date" className={small} value={from} onChange={(e) => setFrom(e.target.value)} />}
        <input aria-label={rep === 'day' ? 'Day' : 'To'} type="date" className={small} value={to} onChange={(e) => setTo(e.target.value)} />
        {csvName[rep] && (
          <button
            className={ru.btnSecondary}
            onClick={() =>
              booksApi
                .csv(csvName[rep] as string, rep === 'ie' || rep === 'gst' ? { from, to } : rep === 'day' ? { from: to, to } : { to })
                .then((t) => downloadCsv(rep === 'day' ? `day-book-${to}.csv` : `${csvName[rep]}.csv`, t))
                .catch((err) => setError(errorMessage(err, 'Could not download')))
            }
          >
            Download
          </button>
        )}
        {rep === 'audit' && (
          <button
            className={ru.btnSecondary}
            onClick={() =>
              booksApi
                .csv('vouchers', { from, to })
                .then((t) => downloadCsv('audit-trail.csv', t))
                .catch((err) => setError(errorMessage(err, 'Could not download')))
            }
          >
            Download the audit trail
          </button>
        )}
      </div>
      {error && <div className={ru.alertError}>{error}</div>}
      {data !== null && rep === 'ie' && (() => {
        const d = data as Awaited<ReturnType<typeof booksApi.incomeExpenditure>>['data'];
        return (
          <div className="grid gap-3 sm:grid-cols-2">
            {rowsTable('Income', d.income, d.totalIncome)}
            {rowsTable('Expenditure', d.expense, d.totalExpense)}
            <div className={`${d.surplus >= 0 ? ru.alertOk : ru.alertError} sm:col-span-2`}>{d.surplus >= 0 ? `Surplus ${inr(d.surplus)}` : `Deficit ${inr(-d.surplus)}`}</div>
          </div>
        );
      })()}
      {data !== null && rep === 'bs' && (() => {
        const d = data as Awaited<ReturnType<typeof booksApi.balanceSheet>>['data'];
        return (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-3">
              {rowsTable('Funds', [...d.funds, { accountId: 'surplus', code: '', name: 'Surplus to date', amount: d.surplus }], d.funds.reduce((s, r) => s + r.amount, 0) + d.surplus)}
              {rowsTable('Liabilities', d.liabilities, d.liabilities.reduce((s, r) => s + r.amount, 0))}
            </div>
            {rowsTable('Assets', d.assets, d.totalAssets)}
            <div className={`${d.balanced ? ru.alertOk : ru.alertError} sm:col-span-2`}>{d.balanced ? 'The balance sheet balances.' : `Out by ${inr(d.totalAssets - d.totalLiabilities)}. Check opening balances.`}</div>
          </div>
        );
      })()}
      {data !== null && rep === 'tb' && (() => {
        const d = data as Awaited<ReturnType<typeof booksApi.trialBalance>>['data'];
        return (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th>Code</th>
                <th>Account</th>
                <th className="text-right">Debit</th>
                <th className="text-right">Credit</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.accountId} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{r.code}</td>
                  <td>{r.name}</td>
                  <td className="text-right">{r.debit ? inr(r.debit) : ''}</td>
                  <td className="text-right">{r.credit ? inr(r.credit) : ''}</td>
                </tr>
              ))}
              <tr className="border-t font-medium">
                <td />
                <td>Total</td>
                <td className="text-right">{inr(d.debit)}</td>
                <td className="text-right">{inr(d.credit)}</td>
              </tr>
            </tbody>
          </table>
        );
      })()}
      {data !== null && rep === 'day' && (() => {
        const d = data as Awaited<ReturnType<typeof booksApi.dayBook>>['data'];
        return (
          <div className={ru.list}>
            {d.entries.length === 0 && <div className={ru.empty}>Nothing on this day.</div>}
            {d.entries.map((v) => (
              <div key={v._id} className={ru.listItem}>
                <div className="flex justify-between">
                  <span>
                    {v.number} · {v.narration}
                  </span>
                  <span>{inr(v.total)}</span>
                </div>
                <div className={`${ru.muted} text-xs`}>{v.lines.map((l) => `${l.account ? `${l.account.code} ${l.account.name}` : names.get(l.accountId)} ${l.debit ? `Dr ${inr(l.debit)}` : `Cr ${inr(l.credit)}`}`).join(' · ')}</div>
              </div>
            ))}
          </div>
        );
      })()}
      {data !== null && rep === 'gst' && (() => {
        const d = data as Awaited<ReturnType<typeof booksApi.gst>>['data'];
        return (
          <div className="space-y-3">
            <div className={ru.card}>
              <h3 className={ru.sectionTitle}>GST collected on fees</h3>
              {d.output.length === 0 && <p className={ru.muted}>No GST on fees in this period.</p>}
              {d.output.map((r) => (
                <div key={r.rate} className="flex justify-between text-sm">
                  <span>
                    {r.rate}% on {inr(r.taxable)}
                  </span>
                  <span>{inr(r.gst)}</span>
                </div>
              ))}
            </div>
            <div className={ru.card}>
              <h3 className={ru.sectionTitle}>GST paid on bills</h3>
              {d.input.map((r) => (
                <div key={r.rate} className="flex justify-between text-sm">
                  <span>
                    {r.rate}% on {inr(r.taxable)} ({r.bills} bills)
                  </span>
                  <span>
                    {inr(r.gst)} {r.claimable ? `(claimable ${inr(r.claimable)})` : ''}
                  </span>
                </div>
              ))}
            </div>
            <div className={ru.alertInfo}>
              GST to pay: {inr(d.payable)}. {d.note}
            </div>
          </div>
        );
      })()}
      {data !== null && rep === 'audit' && <AuditView d={data as AuditChecks} />}
    </div>
  );
}

function AuditView({ d }: { d: AuditChecks }) {
  const items: [boolean, string][] = [
    [d.fees.missingCount === 0, d.fees.missingCount === 0 ? `All ${d.fees.receipts} fee receipts are in the books (${inr(d.fees.collected)} collected).` : `${d.fees.missingCount} fee receipts are not in the books: ${d.fees.missingReceipts.slice(0, 10).join(', ')}. Use “Post anything missing” in Settings.`],
    [d.fees.voidNotReversed.length === 0, d.fees.voidNotReversed.length === 0 ? 'Every cancelled receipt is reversed in the books.' : `Cancelled but still in the books: ${d.fees.voidNotReversed.join(', ')}.`],
    [d.payroll.missingPayroll.length === 0, d.payroll.missingPayroll.length === 0 ? `All ${d.payroll.lockedMonths} locked payroll months are in the books.` : `Payroll not in the books for: ${d.payroll.missingPayroll.join(', ')}.`],
    [d.trialBalance.balanced, d.trialBalance.balanced ? 'The trial balance agrees.' : `The trial balance is out by ${inr(Math.abs(d.trialBalance.debit - d.trialBalance.credit))} (check opening balances).`],
  ];
  return (
    <div className="space-y-2">
      <div className={d.allClear ? ru.alertOk : ru.alertError}>{d.allClear ? 'All checks pass.' : 'Some checks need a look.'}</div>
      {items.map(([ok, text], i) => (
        <div key={i} className="flex gap-2 text-sm">
          <span className={ok ? 'text-emerald-700' : 'text-red-700'}>{ok ? '✓' : '✗'}</span>
          <span>{text}</span>
        </div>
      ))}
      <div className={ru.card}>
        <h3 className={ru.sectionTitle}>Vouchers entered by hand</h3>
        {d.manualVouchers.length === 0 && <p className={ru.muted}>None in this period.</p>}
        {d.manualVouchers.map((m, i) => (
          <div key={i} className="flex justify-between text-sm">
            <span>{m.by}</span>
            <span>
              {m.count} vouchers · {inr(m.total)}
            </span>
          </div>
        ))}
        <p className={`${ru.muted} mt-2`}>
          {d.reversals} reversals in this period. {d.closedUpTo ? `Books closed up to ${dayText(d.closedUpTo)}.` : 'No period is closed yet.'}
        </p>
      </div>
    </div>
  );
}

function Budget({ chart, isAdmin }: { chart: LedgerAccount[]; isAdmin: boolean }) {
  const [year, setYear] = useState(fyOf());
  const [lines, setLines] = useState<Record<string, string>>({});
  const [actual, setActual] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    booksApi
      .budgets(year)
      .then((r) => setLines(Object.fromEntries(r.data.map((b) => [b.accountId, rupees(b.amount)]))))
      .catch((err) => setError(errorMessage(err, 'Could not load the budget')));
    booksApi
      .incomeExpenditure({ year })
      .then((r) => setActual(Object.fromEntries([...r.data.income, ...r.data.expense].map((x) => [x.accountId, x.amount]))))
      .catch(() => undefined);
  }, [year]);
  const save = () =>
    booksApi
      .saveBudgets(
        year,
        chart.filter((a) => ['income', 'expense'].includes(a.type)).map((a) => ({ accountId: a._id, amount: lines[a._id] ? toPaise(lines[a._id]) : null }))
      )
      .then(() => setMsg('Budget saved.'))
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <label className={ru.label}>
        Year
        <input className={ru.input} value={year} onChange={(e) => setYear(e.target.value)} />
      </label>
      {(['income', 'expense'] as AccountType[]).map((t) => (
        <div key={t} className={ru.card}>
          <h2 className={ru.sectionTitle}>{TYPE_TEXT[t]}</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th>Account</th>
                <th>Budget (₹)</th>
                <th className="text-right">So far</th>
                <th className="text-right">Used</th>
              </tr>
            </thead>
            <tbody>
              {chart
                .filter((a) => a.type === t)
                .map((a) => {
                  const b = toPaise(lines[a._id] || '');
                  const used = b ? Math.round(((actual[a._id] || 0) / b) * 100) : null;
                  return (
                    <tr key={a._id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-1">{a.name}</td>
                      <td>
                        <input aria-label={`Budget for ${a.name}`} disabled={!isAdmin} className={`${small} w-32`} value={lines[a._id] || ''} onChange={(e) => setLines({ ...lines, [a._id]: e.target.value })} />
                      </td>
                      <td className="text-right">{inr(actual[a._id] || 0)}</td>
                      <td className={`text-right ${used !== null && used > 100 && t === 'expense' ? 'text-red-700' : ''}`}>{used === null ? '' : `${used}%`}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ))}
      {isAdmin ? (
        <button className={ru.btnPrimary} onClick={() => void save()}>
          Save budget
        </button>
      ) : (
        <p className={ru.muted}>The school admin sets the budget.</p>
      )}
    </div>
  );
}

function BookSettings({ isAdmin }: { isAdmin: boolean }) {
  const [s, setS] = useState<BooksSettings | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    booksApi
      .settings()
      .then((r) => setS(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load settings')));
  }, []);
  if (!s) return error ? <div className={ru.alertError}>{error}</div> : null;
  const save = () =>
    booksApi
      .saveSettings({ booksFrom: iso(s.booksFrom) || null, closedUpTo: iso(s.closedUpTo) || null, autoPost: s.autoPost, gstin: s.gstin })
      .then((r) => (setS(r.data), setMsg('Saved.'), setError('')))
      .catch((err) => setError(errorMessage(err, 'Could not save')));
  return (
    <div className="space-y-3">
      {error && <div className={ru.alertError}>{error}</div>}
      {msg && <div className={ru.alertOk}>{msg}</div>}
      <div className={`${ru.card} grid gap-3 sm:grid-cols-2`}>
        <label className={ru.label}>
          Books start on
          <input className={ru.input} type="date" disabled={!isAdmin} value={iso(s.booksFrom)} onChange={(e) => setS({ ...s, booksFrom: e.target.value })} />
        </label>
        <label className={ru.label}>
          Closed up to (nothing can be dated on or before this)
          <input className={ru.input} type="date" max={today()} disabled={!isAdmin} value={iso(s.closedUpTo)} onChange={(e) => setS({ ...s, closedUpTo: e.target.value })} />
        </label>
        <label className={ru.label}>
          School GSTIN (if registered)
          <input className={ru.input} disabled={!isAdmin} value={s.gstin} onChange={(e) => setS({ ...s, gstin: e.target.value })} />
        </label>
        <label className="text-sm">
          <input type="checkbox" disabled={!isAdmin} checked={s.autoPost} onChange={(e) => setS({ ...s, autoPost: e.target.checked })} /> Put fee receipts and payroll into the books on their own
        </label>
      </div>
      {isAdmin ? (
        <div className="flex flex-wrap gap-2">
          <button className={ru.btnPrimary} onClick={() => void save()}>
            Save
          </button>
          <button
            className={ru.btnSecondary}
            onClick={() =>
              booksApi
                .postMissing()
                .then((r) => setMsg(`Posted ${r.data.receipts} receipts, ${r.data.cancelled} cancellations, ${r.data.payroll} payroll months and ${r.data.salaryPayments} salary payments.`))
                .catch((err) => setError(errorMessage(err, 'Could not post')))
            }
          >
            Post anything missing
          </button>
        </div>
      ) : (
        <p className={ru.muted}>The school admin changes these.</p>
      )}
    </div>
  );
}
