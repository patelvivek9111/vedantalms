import React, { useEffect, useMemo, useState } from 'react';
import { DAY_SHORT, Slot, BellSchedule, timetableApi } from './registrar/timetableApi';
import { errorMessage } from './registrar/sisPeopleApi';

/** A teacher's own weekly timetable, with any cover they have today. */
export function MyTimetable() {
  const today = new Date().toISOString().slice(0, 10);
  const [data, setData] = useState<{ schedule: BellSchedule | null; slots: Slot[]; cover: (Slot & { reason?: string })[] } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    timetableApi
      .mine(today)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load your timetable')));
  }, [today]);

  const slotAt = useMemo(() => {
    const m = new Map<string, Slot>();
    for (const s of data?.slots || []) m.set(`${s.day}|${s.periodIndex}`, s);
    return m;
  }, [data]);

  const schedule = data?.schedule;
  const days = schedule?.days?.length ? schedule.days : [...new Set((data?.slots || []).map((s) => s.day))].sort();
  const periods = schedule?.periods?.length
    ? schedule.periods
    : [...new Set((data?.slots || []).map((s) => s.periodIndex))].sort((a, b) => a - b).map((i) => ({ index: i, label: String(i + 1), start: '', end: '', isBreak: false }));

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">My timetable</h1>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
      {data && data.cover.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Cover today:</strong>{' '}
          {data.cover.map((c) => `period ${c.periodIndex + 1}, ${c.classLabel} ${c.subject}${c.reason ? ` (${c.reason})` : ''}`).join('; ')}
        </div>
      )}
      {data && !data.slots.length && <p className="text-sm text-slate-500">You have no periods in the timetable yet.</p>}
      {data && data.slots.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          <table className="min-w-full text-sm" aria-label="My timetable">
            <thead>
              <tr>
                <th className="p-2 text-left text-xs text-slate-500">Period</th>
                {days.map((d) => (
                  <th key={d} className="p-2 text-left text-xs text-slate-500">
                    {DAY_SHORT[d]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <tr key={p.index} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="whitespace-nowrap p-2 text-xs text-slate-600">
                    {p.label || p.index + 1}
                    {p.start && <div className="text-[10px] text-slate-400">{p.start}–{p.end}</div>}
                  </td>
                  {days.map((d) => {
                    if (p.isBreak) return <td key={d} className="bg-slate-50 p-2 text-center text-xs text-slate-400 dark:bg-slate-800/50">{p.label}</td>;
                    const s = slotAt.get(`${d}|${p.index}`);
                    return (
                      <td key={d} className="p-2">
                        {s ? (
                          <>
                            <div className="font-medium text-slate-900 dark:text-slate-100">{s.classLabel}</div>
                            <div className="text-xs text-slate-500">{s.subject}</div>
                          </>
                        ) : (
                          <span className="text-xs text-slate-300">Free</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default MyTimetable;
