import React, { useCallback, useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { StudentPicker } from '../welfare/Welfare';
import { DAYS, Hostel, MEALS, MEAL_TEXT, OutPass, RoomBeds, campusApi, day, who } from '../registrar/campusApi';

type Tab = 'rooms' | 'passes';

/** The warden's desk: hostels, rooms and beds, the mess menu and out-passes. */
export function HostelDesk() {
  const [tab, setTab] = useState<Tab>('rooms');
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-1">
        {(
          [
            ['rooms', 'Rooms and beds'],
            ['passes', 'Out-passes'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'rooms' ? <Hostels /> : <OutPasses />}
    </div>
  );
}

type Form = { _id?: string; name: string; gender: Hostel['gender']; wardenName: string; wardenPhone: string; rooms: { _id?: string; number: string; floor: string; beds: string }[]; menu: Record<string, string>; roomFee: string; messFee: string };
const key = (d: number, m: string) => `${d}:${m}`;
const toForm = (h?: Hostel): Form => ({
  _id: h?._id,
  name: h?.name || '',
  gender: h?.gender || 'mixed',
  wardenName: h?.wardenName || '',
  wardenPhone: h?.wardenPhone || '',
  rooms: h ? h.rooms.map((r) => ({ _id: r._id, number: r.number, floor: r.floor, beds: String(r.beds) })) : [{ number: '', floor: '', beds: '2' }],
  menu: Object.fromEntries((h?.menu || []).map((m) => [key(m.day, m.meal), m.items])),
  roomFee: h?.roomFee ? String(h.roomFee / 100) : '',
  messFee: h?.messFee ? String(h.messFee / 100) : '',
});

function Hostels() {
  const [list, setList] = useState<Hostel[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    campusApi
      .hostels()
      .then((r) => setList(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load hostels')));
  }, []);
  useEffect(load, [load]);
  const save = async () => {
    if (!form) return;
    setError('');
    try {
      await campusApi.saveHostel(form._id, {
        name: form.name,
        gender: form.gender,
        wardenName: form.wardenName,
        wardenPhone: form.wardenPhone,
        rooms: form.rooms.filter((r) => r.number.trim()).map((r) => ({ ...r, beds: Number(r.beds) })) as unknown as Hostel['rooms'],
        menu: Object.entries(form.menu)
          .filter(([, v]) => v.trim())
          .map(([k, items]) => ({ day: Number(k.split(':')[0]), meal: k.split(':')[1], items })),
        roomFee: Math.round(Number(form.roomFee || 0) * 100),
        messFee: Math.round(Number(form.messFee || 0) * 100),
      });
      setForm(null);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the hostel'));
    }
  };
  if (openId && !form) return <Beds id={openId} onBack={() => { setOpenId(null); load(); }} />;
  if (form)
    return (
      <section className={`${ru.card} space-y-3`} aria-label="Hostel form">
        {error && <p className={ru.alertError}>{error}</p>}
        <div className="grid gap-2 sm:grid-cols-4">
          <label className={ru.label}>
            Name *
            <input className={ru.input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className={ru.label}>
            For
            <select className={ru.select} value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as Hostel['gender'] })}>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
              <option value="mixed">Anyone</option>
            </select>
          </label>
          <label className={ru.label}>
            Warden
            <input className={ru.input} value={form.wardenName} onChange={(e) => setForm({ ...form, wardenName: e.target.value })} />
          </label>
          <label className={ru.label}>
            Warden phone
            <input className={ru.input} value={form.wardenPhone} onChange={(e) => setForm({ ...form, wardenPhone: e.target.value })} />
          </label>
          <label className={ru.label}>
            Room fee a year (₹)
            <input className={ru.input} inputMode="decimal" value={form.roomFee} onChange={(e) => setForm({ ...form, roomFee: e.target.value })} />
          </label>
          <label className={ru.label}>
            Mess fee a year (₹)
            <input className={ru.input} inputMode="decimal" value={form.messFee} onChange={(e) => setForm({ ...form, messFee: e.target.value })} />
          </label>
        </div>
        <h3 className={ru.sectionTitle}>Rooms</h3>
        {form.rooms.map((r, i) => {
          const set = (p: Partial<Form['rooms'][number]>) => setForm({ ...form, rooms: form.rooms.map((x, j) => (j === i ? { ...x, ...p } : x)) });
          return (
            <div key={r._id || `n${i}`} className="flex flex-wrap gap-2">
              <input aria-label={`Room ${i + 1} number`} className={`${ru.input} w-28`} placeholder="Room" value={r.number} onChange={(e) => set({ number: e.target.value })} />
              <input aria-label={`Room ${i + 1} floor`} className={`${ru.input} w-28`} placeholder="Floor" value={r.floor} onChange={(e) => set({ floor: e.target.value })} />
              <input aria-label={`Room ${i + 1} beds`} className={`${ru.input} w-20`} inputMode="numeric" value={r.beds} onChange={(e) => set({ beds: e.target.value })} />
              <button type="button" className={ru.btnGhost} onClick={() => setForm({ ...form, rooms: form.rooms.filter((_, j) => j !== i) })}>
                Remove
              </button>
            </div>
          );
        })}
        <button type="button" className={ru.btnSecondary} onClick={() => setForm({ ...form, rooms: [...form.rooms, { number: '', floor: '', beds: '2' }] })}>
          Add room
        </button>
        <h3 className={ru.sectionTitle}>Mess menu</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th />
                {MEALS.map((m) => (
                  <th key={m} className="text-left">
                    {MEAL_TEXT[m]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((d, di) => (
                <tr key={d}>
                  <td className="pr-2 font-medium">{d}</td>
                  {MEALS.map((m) => (
                    <td key={m} className="p-0.5">
                      <input aria-label={`${d} ${MEAL_TEXT[m]}`} className="w-full rounded border border-slate-300 px-1 py-0.5" value={form.menu[key(di, m)] || ''} onChange={(e) => setForm({ ...form, menu: { ...form.menu, [key(di, m)]: e.target.value } })} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex gap-2">
          <button type="button" className={ru.btnPrimary} disabled={!form.name.trim()} onClick={save}>
            Save hostel
          </button>
          <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
            Cancel
          </button>
        </div>
      </section>
    );
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      <div className="flex justify-end">
        <button type="button" className={ru.btnPrimary} onClick={() => setForm(toForm())}>
          New hostel
        </button>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-slate-500">No hostels yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {list.map((h) => (
            <li key={h._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div>
                <p className="font-medium">{h.name}</p>
                <p className="text-xs text-slate-500">
                  {h.occupied} of {h.beds} beds taken · {h.rooms.length} rooms · warden {h.wardenName || '–'}
                </p>
              </div>
              <span className="flex gap-2">
                <button type="button" className={ru.btnGhost} onClick={() => setForm(toForm(h))}>
                  Edit {h.name}
                </button>
                <button type="button" className={ru.btnSecondary} onClick={() => setOpenId(h._id)}>
                  Beds in {h.name}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Beds({ id, onBack }: { id: string; onBack: () => void }) {
  const [data, setData] = useState<RoomBeds | null>(null);
  const [pick, setPick] = useState<{ roomId: string; bed: number } | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    campusApi
      .rooms(id)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load rooms')));
  }, [id]);
  useEffect(load, [load]);
  return (
    <section className={`${ru.card} space-y-3`}>
      <button type="button" className={ru.btnGhost} onClick={onBack}>
        ← Hostels
      </button>
      {error && <p className={ru.alertError}>{error}</p>}
      {pick && (
        <div className={ru.cardMuted}>
          <StudentPicker
            label="Student for this bed"
            onPick={async (s) => {
              setError('');
              try {
                await campusApi.giveBed({ studentId: s._id, hostelId: id, ...pick });
                setPick(null);
                load();
              } catch (err) {
                setError(errorMessage(err, 'Could not give the bed'));
              }
            }}
          />
        </div>
      )}
      {data && (
        <div className="grid gap-2 sm:grid-cols-3">
          {data.rooms.map((r) => (
            <div key={r._id} className={ru.cardMuted}>
              <p className="font-semibold">
                Room {r.number} {r.floor && <span className="text-xs font-normal text-slate-500">floor {r.floor}</span>}
              </p>
              <ul className="mt-1 space-y-1 text-sm">
                {r.beds.map((b) => (
                  <li key={b.bed} className="flex items-center justify-between gap-1">
                    <span>
                      Bed {b.bed}: {b.student ? who(b.student) : <span className="text-slate-400">free</span>}
                      {b.away && <span className="ml-1 text-xs text-amber-700">on out-pass</span>}
                    </span>
                    {b.allocationId ? (
                      <button
                        type="button"
                        className={ru.cardAction}
                        onClick={async () => {
                          await campusApi.freeBed(b.allocationId as string);
                          load();
                        }}
                      >
                        Free bed {b.bed}
                      </button>
                    ) : (
                      <button type="button" className={ru.cardAction} onClick={() => setPick({ roomId: r._id, bed: b.bed })}>
                        Fill room {r.number} bed {b.bed}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const STEPS: Record<OutPass['status'], { step: 'approve' | 'reject' | 'out' | 'back'; label: string }[]> = {
  requested: [
    { step: 'approve', label: 'Approve' },
    { step: 'reject', label: 'Reject' },
  ],
  approved: [{ step: 'out', label: 'Signed out' }],
  out: [{ step: 'back', label: 'Back in' }],
  rejected: [],
  returned: [],
};

function OutPasses() {
  const [rows, setRows] = useState<OutPass[]>([]);
  const [student, setStudent] = useState<{ _id: string; firstName: string } | null>(null);
  const [f, setF] = useState({ from: '', to: '', reason: '', goingWith: '' });
  const [error, setError] = useState('');
  const load = useCallback(() => {
    campusApi
      .outPasses()
      .then((r) => setRows(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load out-passes')));
  }, []);
  useEffect(load, [load]);
  const move = async (id: string, step: 'approve' | 'reject' | 'out' | 'back') => {
    setError('');
    try {
      await campusApi.moveOutPass(id, step);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not update'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      <details className={ru.cardMuted}>
        <summary className="cursor-pointer text-sm font-semibold">Write an out-pass</summary>
        <div className="mt-2 space-y-2">
          {student ? <p className="text-sm">For {student.firstName}</p> : <StudentPicker label="Student" onPick={setStudent} />}
          <div className="grid gap-2 sm:grid-cols-4">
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
              <input className={ru.input} value={f.goingWith} onChange={(e) => setF({ ...f, goingWith: e.target.value })} placeholder="e.g. father" />
            </label>
          </div>
          <button
            type="button"
            className={ru.btnPrimary}
            disabled={!student || !f.from || !f.to || !f.reason.trim()}
            onClick={async () => {
              setError('');
              try {
                await campusApi.addOutPass({ ...f, studentId: student?._id, from: new Date(f.from).toISOString(), to: new Date(f.to).toISOString() });
                setStudent(null);
                setF({ from: '', to: '', reason: '', goingWith: '' });
                load();
              } catch (err) {
                setError(errorMessage(err, 'Could not save the out-pass'));
              }
            }}
          >
            Save approved out-pass
          </button>
        </div>
      </details>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">No open out-passes.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => (
            <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>
                <strong>{who(r.student)}</strong> · {day(r.from)} to {day(r.to)} · {r.reason}
                {r.requestedByParent && <span className="ml-1 text-xs text-sky-700">asked by parent</span>}
                <span className="ml-1 text-xs text-slate-500">({r.status})</span>
              </span>
              <span className="flex gap-1">
                {STEPS[r.status].map((s) => (
                  <button key={s.step} type="button" className={s.step === 'reject' ? ru.btnGhost : ru.btnSecondary} onClick={() => move(r._id, s.step)}>
                    {s.label}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default HostelDesk;
