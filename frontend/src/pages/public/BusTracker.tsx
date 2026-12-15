import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { TrackerView, trackerApi } from '../registrar/transportApi';

/**
 * The page the bus attendant keeps open on their phone during a trip. No sign-in: the link
 * itself is the key. It shares the phone's location while a trip runs and lets the attendant
 * mark who boarded and who got off.
 */
export function BusTracker() {
  const { token = '' } = useParams();
  const [view, setView] = useState<TrackerView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [gps, setGps] = useState<'off' | 'on' | 'denied' | 'none'>('off');
  const [last, setLast] = useState('');
  const [error, setError] = useState('');
  const watch = useRef<number | null>(null);
  const lastSent = useRef(0);

  const load = useCallback(() => {
    trackerApi
      .view(token)
      .then((v) => {
        setView(v);
        setState('ready');
      })
      .catch((err) => setState(err?.response?.status === 404 ? 'missing' : 'ready'));
  }, [token]);
  useEffect(load, [load]);

  const stopGps = () => {
    if (watch.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    setGps('off');
  };
  const startGps = () => {
    if (!navigator.geolocation) {
      setGps('none');
      return;
    }
    if (watch.current !== null) return;
    watch.current = navigator.geolocation.watchPosition(
      (p) => {
        setGps('on');
        const now = Date.now();
        if (now - lastSent.current < 5000) return;
        lastSent.current = now;
        trackerApi
          .position(token, { lat: p.coords.latitude, lng: p.coords.longitude, speedKmh: p.coords.speed === null ? null : Math.round(p.coords.speed * 3.6) })
          .then(() => setLast(new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit' })))
          .catch(() => setError('Could not send the position. Check the internet connection.'));
      },
      (e) => setGps(e.code === 1 ? 'denied' : 'off'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  };
  useEffect(() => {
    if (view?.trip) startGps();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.trip?._id]);
  useEffect(() => () => stopGps(), []);

  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
      load();
    } catch (err) {
      setError((err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Something went wrong');
    }
  };

  if (state === 'loading') return <main className="p-6 text-sm text-slate-500">Loading…</main>;
  if (state === 'missing' || !view) return <main className="mx-auto max-w-md p-6"><p className="rounded-lg bg-red-50 p-4 text-red-800">This tracking link does not work. Ask the school office for the current link.</p></main>;
  const trip = view.trip;
  const pickup = trip?.direction === 'pickup';
  return (
    <main className="mx-auto max-w-md space-y-4 p-4 text-slate-900">
      <header>
        <h1 className="text-xl font-semibold">
          {view.route.name} {view.route.vehicle.number && <span className="text-slate-500">· {view.route.vehicle.number}</span>}
        </h1>
        <p className="text-sm text-slate-600">
          {trip ? `${pickup ? 'Morning pick-up' : 'Afternoon drop'} running` : 'No trip running'}
          {gps === 'on' && last ? ` · location sent ${last}` : ''}
        </p>
      </header>
      {gps === 'denied' && <p className="rounded bg-amber-50 p-3 text-sm text-amber-900">Location is blocked. Allow location for this page in the phone’s browser settings, then reload.</p>}
      {gps === 'none' && <p className="rounded bg-amber-50 p-3 text-sm text-amber-900">This phone cannot share its location.</p>}
      {error && <p className="rounded bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!trip ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="rounded-lg bg-sky-700 px-4 py-4 text-lg font-semibold text-white" onClick={() => act(() => trackerApi.start(token, 'pickup'))}>
            Start morning pick-up
          </button>
          <button type="button" className="rounded-lg bg-indigo-700 px-4 py-4 text-lg font-semibold text-white" onClick={() => act(() => trackerApi.start(token, 'drop'))}>
            Start afternoon drop
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="w-full rounded-lg bg-slate-800 px-4 py-3 font-semibold text-white"
          onClick={() =>
            act(async () => {
              await trackerApi.end(token);
              stopGps();
            })
          }
        >
          End trip
        </button>
      )}
      {trip && (
        <ol className="space-y-3">
          {view.stops.map((s) => (
            <li key={s._id} className="rounded-lg border border-slate-200 p-3">
              <p className="font-semibold">
                {s.name} <span className="text-sm font-normal text-slate-500">{pickup ? s.pickupTime : s.dropTime}</span>
              </p>
              <ul className="mt-2 space-y-2">
                {s.students.map((st) => (
                  <li key={st._id} className="flex items-center justify-between gap-2">
                    <span>
                      {st.name} <span className="text-xs text-slate-500">{st.classLabel}</span>
                      {st.status && <span className="ml-1 text-xs font-semibold text-emerald-700">{st.status === 'boarded' ? 'on bus' : st.status === 'dropped' ? 'dropped' : 'absent'}</span>}
                    </span>
                    <span className="flex gap-1">
                      {pickup && st.status !== 'boarded' && (
                        <button type="button" className="rounded bg-emerald-600 px-3 py-2 text-sm font-semibold text-white" onClick={() => act(() => trackerApi.mark(token, st._id, 'boarded'))} aria-label={`Boarded: ${st.name}`}>
                          Boarded
                        </button>
                      )}
                      {!pickup && st.status !== 'dropped' && (
                        <button type="button" className="rounded bg-emerald-600 px-3 py-2 text-sm font-semibold text-white" onClick={() => act(() => trackerApi.mark(token, st._id, 'dropped'))} aria-label={`Dropped: ${st.name}`}>
                          Dropped
                        </button>
                      )}
                      {!st.status && (
                        <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => act(() => trackerApi.mark(token, st._id, 'absent'))} aria-label={`Absent: ${st.name}`}>
                          Absent
                        </button>
                      )}
                    </span>
                  </li>
                ))}
                {s.students.length === 0 && <li className="text-xs text-slate-400">No students at this stop.</li>}
              </ul>
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-slate-500">Keep this page open with the screen on during the trip. Parents are told when the bus is near their stop and when their child boards or gets off.</p>
    </main>
  );
}

export default BusTracker;
