import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { ASSET_STATUS, Asset, Item, PR_STATUS, PurchaseRequest, campusApi, day, rupees } from '../registrar/campusApi';

type Tab = 'stock' | 'assets' | 'requests';

/** The Office's stores: stock items, the asset register and purchase requests. */
export function StoresDesk() {
  const [tab, setTab] = useState<Tab>('requests');
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-1">
        {(
          [
            ['requests', 'Purchase requests'],
            ['stock', 'Stock'],
            ['assets', 'Assets'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'requests' && <PurchaseRequests office />}
      {tab === 'stock' && <Stock />}
      {tab === 'assets' && <Assets />}
    </div>
  );
}

function Stock() {
  const [rows, setRows] = useState<Item[]>([]);
  const [low, setLow] = useState(false);
  const [form, setForm] = useState({ name: '', unit: 'pcs', category: '', reorderLevel: '', openingStock: '' });
  const [qty, setQty] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const load = useCallback(() => {
    campusApi
      .items(low ? { low: '1' } : {})
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load stock')));
  }, [low]);
  useEffect(load, [load]);
  const move = async (it: Item, kind: 'received' | 'issued') => {
    setError('');
    try {
      await campusApi.moveStock(it._id, { qty: Number(qty[it._id]) || 0, kind });
      setQty({ ...qty, [it._id]: '' });
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update the stock'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      <div className="flex flex-wrap items-end gap-2" aria-label="New item">
        <label className={ru.label}>
          New item
          <input className={ru.input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className={ru.label}>
          Unit
          <input className={`${ru.field} mt-1.5 w-20`} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
        </label>
        <label className={ru.label}>
          Reorder at
          <input className={`${ru.field} mt-1.5 w-20`} inputMode="numeric" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} />
        </label>
        <label className={ru.label}>
          In stock now
          <input className={`${ru.field} mt-1.5 w-20`} inputMode="numeric" value={form.openingStock} onChange={(e) => setForm({ ...form, openingStock: e.target.value })} />
        </label>
        <button
          type="button"
          className={ru.btnPrimary}
          disabled={!form.name.trim()}
          onClick={async () => {
            setError('');
            try {
              await campusApi.saveItem(undefined, { ...form, reorderLevel: Number(form.reorderLevel) || 0, openingStock: Number(form.openingStock) || 0 });
              setForm({ name: '', unit: 'pcs', category: '', reorderLevel: '', openingStock: '' });
              load();
            } catch (err) {
              setError(errorMessage(err, 'Could not add the item'));
            }
          }}
        >
          Add item
        </button>
        <label className="ml-auto flex items-center gap-2 text-sm">
          <input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} /> Only running low
        </label>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase text-gray-500">
            <th className="py-1">Item</th>
            <th>In stock</th>
            <th>Reorder at</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((it) => (
            <tr key={it._id} className="border-t border-gray-100 dark:border-gray-800">
              <td className="py-1">{it.name}</td>
              <td className={it.stock <= it.reorderLevel ? 'font-semibold text-red-700' : ''}>
                {it.stock} {it.unit}
              </td>
              <td>{it.reorderLevel}</td>
              <td className="space-x-1 text-right">
                <input aria-label={`Quantity for ${it.name}`} className={`w-20 ${ru.field}`} inputMode="numeric" value={qty[it._id] || ''} onChange={(e) => setQty({ ...qty, [it._id]: e.target.value })} />
                <button type="button" className={ru.cardAction} onClick={() => move(it, 'issued')}>
                  Issue
                </button>
                <button type="button" className={ru.cardAction} onClick={() => move(it, 'received')}>
                  Receive
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const blankAsset = () => ({ name: '', category: '', location: '', assignedTo: '', serialNumber: '', vendor: '', purchaseDate: '', cost: '', warrantyUntil: '', status: 'in_use' });

function Assets() {
  const [data, setData] = useState<{ rows: Asset[]; totalCost: number; count: number } | null>(null);
  const [q, setQ] = useState('');
  const [form, setForm] = useState<(ReturnType<typeof blankAsset> & { _id?: string }) | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(
    (text = '') =>
      campusApi
        .assets({ q: text || undefined })
        .then((r) => setData(r.data))
        .catch((err) => setError(errorMessage(err, 'Could not load assets'))),
    []
  );
  useEffect(() => {
    load();
  }, [load]);
  const save = async () => {
    if (!form) return;
    setError('');
    try {
      const { _id, ...rest } = form;
      await campusApi.saveAsset(_id, { ...rest, cost: Math.round(Number(form.cost || 0) * 100) });
      setForm(null);
      load(q);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the asset'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {form ? (
        <div className="space-y-2" aria-label="Asset form">
          <div className="grid gap-2 sm:grid-cols-3">
            {(
              [
                ['name', 'Name *'],
                ['category', 'Category'],
                ['location', 'Location'],
                ['assignedTo', 'With'],
                ['serialNumber', 'Serial number'],
                ['vendor', 'Bought from'],
                ['cost', 'Cost (₹)'],
              ] as [keyof ReturnType<typeof blankAsset>, string][]
            ).map(([k, label]) => (
              <label key={k} className={ru.label}>
                {label}
                <input className={ru.input} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              </label>
            ))}
            <label className={ru.label}>
              Bought on
              <input type="date" className={ru.input} value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })} />
            </label>
            <label className={ru.label}>
              Warranty until
              <input type="date" className={ru.input} value={form.warrantyUntil} onChange={(e) => setForm({ ...form, warrantyUntil: e.target.value })} />
            </label>
            <label className={ru.label}>
              Status
              <select className={ru.select} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {Object.entries(ASSET_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button type="button" className={ru.btnPrimary} disabled={!form.name.trim()} onClick={save}>
              Save asset
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className={`${ru.label} flex-1`}>
              Find an asset
              <input className={ru.input} value={q} placeholder="Tag, name, serial, room or person" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load(q)} />
            </label>
            <button type="button" className={ru.btnSecondary} onClick={() => load(q)}>
              Search
            </button>
            <button type="button" className={ru.btnPrimary} onClick={() => setForm(blankAsset())}>
              New asset
            </button>
          </div>
          {data && (
            <>
              <p className="text-sm text-gray-600">
                {data.count} assets in use or in store, bought for {rupees(data.totalCost)}
              </p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase text-gray-500">
                    <th className="py-1">Tag</th>
                    <th>Asset</th>
                    <th>Where</th>
                    <th>Status</th>
                    <th>Cost</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((a) => (
                    <tr key={a._id} className={`border-t border-gray-100 dark:border-gray-800 ${a.status === 'disposed' ? 'text-gray-400' : ''}`}>
                      <td className="py-1 font-mono text-xs">{a.tag}</td>
                      <td>{a.name}</td>
                      <td>{[a.location, a.assignedTo].filter(Boolean).join(' · ')}</td>
                      <td>
                        {ASSET_STATUS[a.status]}
                        {a.warrantyUntil && new Date(a.warrantyUntil) > new Date() ? <span className="block text-xs">warranty to {day(a.warrantyUntil)}</span> : null}
                      </td>
                      <td>{a.cost ? rupees(a.cost) : ''}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          className={ru.cardAction}
                          onClick={() =>
                            setForm({
                              _id: a._id,
                              name: a.name,
                              category: a.category,
                              location: a.location,
                              assignedTo: a.assignedTo,
                              serialNumber: a.serialNumber,
                              vendor: a.vendor,
                              purchaseDate: a.purchaseDate ? a.purchaseDate.slice(0, 10) : '',
                              cost: a.cost ? String(a.cost / 100) : '',
                              warrantyUntil: a.warrantyUntil ? a.warrantyUntil.slice(0, 10) : '',
                              status: a.status,
                            })
                          }
                        >
                          Edit {a.tag}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </section>
  );
}

/** Purchase requests. Staff ask; the school admin approves; the Office orders and receives. */
export function PurchaseRequests({ office = false }: { office?: boolean }) {
  const { user } = useAuth();
  const admin = String(user?.role) === 'admin';
  const [rows, setRows] = useState<PurchaseRequest[]>([]);
  const [form, setForm] = useState<{ title: string; reason: string; lines: { name: string; qty: string; unitCost: string }[] } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    campusApi
      .requests()
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load requests')));
  }, []);
  useEffect(load, [load]);
  const step = async (r: PurchaseRequest, s: 'approve' | 'reject' | 'order' | 'receive') => {
    setError('');
    try {
      await campusApi.moveRequest(r._id, { step: s });
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update the request'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {form ? (
        <div className="space-y-2" aria-label="Purchase request">
          <label className={ru.label}>
            What is it for *
            <input className={ru.input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className={ru.label}>
            Why it is needed
            <textarea className={ru.textarea} rows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </label>
          {form.lines.map((l, i) => {
            const set = (p: Partial<typeof l>) => setForm({ ...form, lines: form.lines.map((x, j) => (j === i ? { ...x, ...p } : x)) });
            return (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input aria-label={`Line ${i + 1} item`} className={`${ru.field} min-w-[10rem] flex-1`} placeholder="Item" value={l.name} onChange={(e) => set({ name: e.target.value })} />
                <input aria-label={`Line ${i + 1} quantity`} className={`${ru.field} w-20`} placeholder="Qty" inputMode="decimal" value={l.qty} onChange={(e) => set({ qty: e.target.value })} />
                <input aria-label={`Line ${i + 1} price each`} className={`${ru.field} w-28`} placeholder="₹ each" inputMode="decimal" value={l.unitCost} onChange={(e) => set({ unitCost: e.target.value })} />
              </div>
            );
          })}
          <button type="button" className={ru.btnGhost} onClick={() => setForm({ ...form, lines: [...form.lines, { name: '', qty: '1', unitCost: '' }] })}>
            Add line
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              className={ru.btnPrimary}
              disabled={!form.title.trim() || !form.lines.some((l) => l.name.trim())}
              onClick={async () => {
                setError('');
                try {
                  await campusApi.createRequest({ title: form.title, reason: form.reason, lines: form.lines.filter((l) => l.name.trim()).map((l) => ({ name: l.name, qty: Number(l.qty) || 1, unitCost: Math.round(Number(l.unitCost || 0) * 100) })) });
                  setForm(null);
                  load();
                } catch (err) {
                  setError(errorMessage(err, 'Could not send the request'));
                }
              }}
            >
              Send request
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end">
          <button type="button" className={ru.btnPrimary} onClick={() => setForm({ title: '', reason: '', lines: [{ name: '', qty: '1', unitCost: '' }] })}>
            Ask to buy something
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-gray-500">No requests.</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {rows.map((r) => (
            <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div>
                <p>
                  <span className="font-mono text-xs text-gray-500">{r.number}</span> <strong>{r.title}</strong> · {rupees(r.total)}
                </p>
                <p className="text-xs text-gray-500">
                  {PR_STATUS[r.status]} · asked by {r.requestedByName} on {day(r.createdAt)}
                  {r.decidedByName ? ` · decided by ${r.decidedByName}` : ''}
                  {r.decisionNote ? ` · ${r.decisionNote}` : ''}
                </p>
              </div>
              {office && (
                <span className="flex gap-1">
                  {admin && r.status === 'pending' && (
                    <>
                      <button type="button" className={ru.btnSecondary} onClick={() => step(r, 'approve')}>
                        Approve {r.number}
                      </button>
                      <button type="button" className={ru.btnGhost} onClick={() => step(r, 'reject')}>
                        Reject
                      </button>
                    </>
                  )}
                  {r.status === 'approved' && (
                    <button type="button" className={ru.btnSecondary} onClick={() => step(r, 'order')}>
                      Mark ordered
                    </button>
                  )}
                  {r.status === 'ordered' && (
                    <button type="button" className={ru.btnSecondary} onClick={() => step(r, 'receive')}>
                      Mark received
                    </button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default StoresDesk;
