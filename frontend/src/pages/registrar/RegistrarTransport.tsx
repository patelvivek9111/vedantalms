import React, { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { MiniStudent, Roster, Route, Stop, Vehicle, ago, mapsLink, trackingUrl, transportApi } from './transportApi';

const blankVehicle = (): Vehicle => ({ number: '', capacity: 40, driverName: '', driverPhone: '', attendantName: '', attendantPhone: '' });
const blankStop = (order: number): Stop => ({ name: '', order, pickupTime: '', dropTime: '', lat: null, lng: null, fee: 0 });
type Form = { _id?: string; name: string; code: string; vehicle: Vehicle; stops: (Omit<Stop, 'fee' | 'lat' | 'lng'> & { fee: string; lat: string; lng: string })[]; active: boolean };

const toForm = (r?: Route): Form =>
  r
    ? { _id: r._id, name: r.name, code: r.code, vehicle: { ...blankVehicle(), ...r.vehicle }, active: r.active, stops: r.stops.map((s) => ({ ...s, fee: s.fee ? String(s.fee / 100) : '', lat: s.lat === null ? '' : String(s.lat), lng: s.lng === null ? '' : String(s.lng) })) }
    : { name: '', code: '', vehicle: blankVehicle(), active: true, stops: [{ ...blankStop(0), fee: '', lat: '', lng: '' }] };

/** The Office's transport desk: routes and stops, who sits where, and each bus's tracking link. */
export function RegistrarTransport() {
  const [routes, setRoutes] = useState<Route[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    transportApi
      .routes()
      .then((r) => setRoutes(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load routes')));
  }, []);
  useEffect(load, [load]);

  const save = async () => {
    if (!form) return;
    setError('');
    const body = {
      name: form.name,
      code: form.code,
      vehicle: { ...form.vehicle, capacity: Number(form.vehicle.capacity) || 1 },
      active: form.active,
      stops: form.stops
        .filter((s) => s.name.trim())
        .map((s, i) => ({ ...s, order: i, fee: Math.round(Number(s.fee || 0) * 100), lat: s.lat === '' ? null : Number(s.lat), lng: s.lng === '' ? null : Number(s.lng) })),
    };
    try {
      if (form._id) await transportApi.updateRoute(form._id, body);
      else await transportApi.createRoute(body);
      setForm(null);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the route'));
    }
  };

  const open = routes.find((r) => r._id === openId);
  if (open && !form) return <RouteDetail route={open} onBack={() => { setOpenId(null); load(); }} onEdit={() => setForm(toForm(open))} />;

  return (
    <div className={ru.page}>
      <div>
        <h2 className={ru.title}>Transport</h2>
        <p className={ru.subtitle}>Bus routes, stops and seats. Each bus is tracked from the attendant’s phone with its own tracking link.</p>
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {form ? (
        <section className={`${ru.card} space-y-3`} aria-label="Route form">
          <div className="grid gap-3 sm:grid-cols-4">
            <label className={ru.label}>
              Route name *
              <input className={ru.input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className={ru.label}>
              Code
              <input className={ru.input} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </label>
            <label className={ru.label}>
              Bus number
              <input className={ru.input} value={form.vehicle.number} onChange={(e) => setForm({ ...form, vehicle: { ...form.vehicle, number: e.target.value } })} />
            </label>
            <label className={ru.label}>
              Seats
              <input className={ru.input} inputMode="numeric" value={form.vehicle.capacity} onChange={(e) => setForm({ ...form, vehicle: { ...form.vehicle, capacity: Number(e.target.value) || 0 } })} />
            </label>
            {(
              [
                ['driverName', 'Driver'],
                ['driverPhone', 'Driver phone'],
                ['attendantName', 'Attendant'],
                ['attendantPhone', 'Attendant phone'],
              ] as [keyof Vehicle, string][]
            ).map(([k, label]) => (
              <label key={k} className={ru.label}>
                {label}
                <input className={ru.input} value={String(form.vehicle[k] ?? '')} onChange={(e) => setForm({ ...form, vehicle: { ...form.vehicle, [k]: e.target.value } })} />
              </label>
            ))}
          </div>
          <h3 className={ru.sectionTitle}>Stops in order</h3>
          <p className="text-xs text-gray-500">Add the map position (latitude, longitude) to send parents an alert when the bus is close. In Google Maps, press and hold the stop to copy it.</p>
          {form.stops.map((s, i) => {
            const set = (patch: Partial<Form['stops'][number]>) => setForm({ ...form, stops: form.stops.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <div key={s._id || `new-${i}`} className="grid gap-2 sm:grid-cols-7">
                <input aria-label={`Stop ${i + 1} name`} className={`${ru.input} sm:col-span-2`} placeholder="Stop name" value={s.name} onChange={(e) => set({ name: e.target.value })} />
                <input aria-label={`Stop ${i + 1} pick-up time`} type="time" className={ru.input} value={s.pickupTime} onChange={(e) => set({ pickupTime: e.target.value })} />
                <input aria-label={`Stop ${i + 1} drop time`} type="time" className={ru.input} value={s.dropTime} onChange={(e) => set({ dropTime: e.target.value })} />
                <input
                  aria-label={`Stop ${i + 1} map position`}
                  className={ru.input}
                  placeholder="12.97, 77.59"
                  value={s.lat && s.lng ? `${s.lat}, ${s.lng}` : s.lat}
                  onChange={(e) => {
                    const [la = '', ln = ''] = e.target.value.split(',').map((x) => x.trim());
                    set({ lat: la, lng: ln });
                  }}
                />
                <input aria-label={`Stop ${i + 1} yearly fee`} className={ru.input} placeholder="Fee ₹ a year" inputMode="decimal" value={s.fee} onChange={(e) => set({ fee: e.target.value })} />
                <button type="button" className={ru.btnGhost} onClick={() => setForm({ ...form, stops: form.stops.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            );
          })}
          <button type="button" className={ru.btnSecondary} onClick={() => setForm({ ...form, stops: [...form.stops, { ...blankStop(form.stops.length), fee: '', lat: '', lng: '' }] })}>
            Add stop
          </button>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Route is running
          </label>
          <div className="flex gap-2">
            <button type="button" className={ru.btnPrimary} disabled={!form.name.trim()} onClick={save}>
              Save route
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </section>
      ) : (
        <section className={`${ru.card} space-y-3`}>
          <div className="flex justify-end">
            <button type="button" className={ru.btnPrimary} onClick={() => setForm(toForm())}>
              New route
            </button>
          </div>
          {routes.length === 0 ? (
            <p className="text-sm text-gray-500">No routes yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {routes.map((r) => (
                <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div>
                    <p className="font-medium">
                      {r.name} {r.code && <span className="text-gray-500">({r.code})</span>} {!r.active && <span className={ru.pill}>not running</span>}
                    </p>
                    <p className="text-xs text-gray-500">
                      {r.vehicle.number || 'No bus number'} · {r.seats} of {r.vehicle.capacity} seats · {r.stops.length} stops
                      {r.trip ? ` · on a ${r.trip.direction === 'pickup' ? 'morning' : 'afternoon'} trip` : ''}
                      {r.live && r.lastPosition?.lat !== null && r.lastPosition?.lng !== null && r.lastPosition ? (
                        <>
                          {' · '}
                          <a className="text-blue-700 underline" href={mapsLink(r.lastPosition.lat as number, r.lastPosition.lng as number)} target="_blank" rel="noreferrer">
                            live {ago(r.lastPosition.at)}
                          </a>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <button type="button" className={ru.btnSecondary} onClick={() => setOpenId(r._id)}>
                    Open {r.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function RouteDetail({ route, onBack, onEdit }: { route: Route; onBack: () => void; onEdit: () => void }) {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [token, setToken] = useState(route.trackingToken);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<MiniStudent[]>([]);
  const [stopId, setStopId] = useState(route.stops[0]?._id || '');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    transportApi
      .roster(route._id)
      .then((r) => setRoster(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the roster')));
  }, [route._id]);
  useEffect(load, [load]);

  const seat = async (s: MiniStudent) => {
    setError('');
    try {
      await transportApi.seat({ studentId: s._id, routeId: route._id, stopId });
      setFound(found.filter((x) => x._id !== s._id));
      setNotice(`${s.firstName} added.`);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not add the student'));
    }
  };
  const link = trackingUrl(token);
  const seats = roster?.route.seats ?? route.seats;
  return (
    <div className={ru.page}>
      <div className="flex items-center justify-between">
        <button type="button" className={ru.btnGhost} onClick={onBack}>
          ← Transport
        </button>
        <button type="button" className={ru.btnSecondary} onClick={onEdit}>
          Edit route
        </button>
      </div>
      <div>
        <h2 className={ru.title}>{route.name}</h2>
        <p className={ru.subtitle}>
          {route.vehicle.number} · {seats} of {route.vehicle.capacity} seats · driver {route.vehicle.driverName || '–'} {route.vehicle.driverPhone}
        </p>
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <section className={`${ru.card} flex flex-wrap items-center gap-4`} aria-label="Tracking link">
        <QRCodeSVG value={link} size={96} aria-label="Tracking link code" />
        <div className="min-w-0 flex-1 space-y-1 text-sm">
          <p className="font-semibold">Tracking link for the bus</p>
          <p className="text-xs text-gray-500">Open it on the attendant’s phone and keep it open during the trip. It sends the bus position and lets the attendant mark who boarded. Anyone with the link can do this, so change it if it is shared by mistake.</p>
          <p className="break-all font-mono text-xs">{link}</p>
          <div className="flex gap-2">
            <button type="button" className={ru.btnSecondary} onClick={() => navigator.clipboard?.writeText(link).then(() => setNotice('Link copied.'))}>
              Copy link
            </button>
            <button
              type="button"
              className={ru.btnGhost}
              onClick={async () => {
                try {
                  setToken((await transportApi.newLink(route._id)).data.trackingToken);
                  setNotice('New link made. The old one no longer works.');
                } catch (err) {
                  setError(errorMessage(err, 'Could not change the link'));
                }
              }}
            >
              Make a new link
            </button>
          </div>
        </div>
      </section>
      <section className={`${ru.card} space-y-2`}>
        <h3 className={ru.cardTitle}>Add students</h3>
        <div className="flex flex-wrap items-end gap-2">
          <label className={ru.label}>
            Stop
            <select className={ru.select} value={stopId} onChange={(e) => setStopId(e.target.value)}>
              {route.stops.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className={`${ru.label} flex-1`}>
            Students without a bus
            <input className={ru.input} value={q} placeholder="Name, admission number, or class like 6-A" onChange={(e) => setQ(e.target.value)} />
          </label>
          <button type="button" className={ru.btnSecondary} onClick={async () => setFound((await transportApi.unseated(q)).data)}>
            Search
          </button>
        </div>
        {found.length > 0 && (
          <ul className="flex flex-wrap gap-1">
            {found.map((s) => (
              <li key={s._id}>
                <button type="button" className={ru.btnGhost} onClick={() => seat(s)}>
                  + {s.firstName} {s.lastName} · {s.admissionNumber} · {[s.classLevel, s.section].filter(Boolean).join('-')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>Stops and students</h3>
        {!roster ? (
          <p className="text-sm text-gray-500">Loading…</p>
        ) : (
          <ol className="mt-2 space-y-3 text-sm">
            {roster.stops.map((s) => (
              <li key={s._id}>
                <p className="font-medium">
                  {s.name} <span className="text-xs text-gray-500">pick-up {s.pickupTime || '–'} · drop {s.dropTime || '–'}{s.lat === null ? ' · no map position' : ''}</span>
                </p>
                {s.students.length === 0 ? (
                  <p className="text-xs text-gray-400">No students.</p>
                ) : (
                  <ul className="ml-4">
                    {s.students.map((x) => (
                      <li key={x.allocationId} className="flex items-center gap-2">
                        {x.student.firstName} {x.student.lastName} · {x.student.admissionNumber} · {[x.student.classLevel, x.student.section].filter(Boolean).join('-')}
                        {x.direction !== 'both' && <span className="text-xs text-gray-500">({x.direction === 'pickup' ? 'mornings only' : 'afternoons only'})</span>}
                        <button
                          type="button"
                          className={ru.cardAction}
                          onClick={async () => {
                            await transportApi.unseat(x.allocationId);
                            load();
                          }}
                        >
                          Remove {x.student.firstName}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

export default RegistrarTransport;
