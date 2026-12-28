const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type Due = { text: string; tone: 'late' | 'soon' | 'later' };

/** "Late by 3 h", "Due in 40 min" or "Due Tue 10:00", with a tone for how pressing it is. */
export function dueIn(iso: string | null | undefined, now = Date.now()): Due | null {
  if (!iso) return null;
  const at = new Date(iso).getTime();
  const left = at - now;
  if (left < 0) return { text: `Late by ${span(-left)}`, tone: 'late' };
  if (left < HOUR) return { text: `Due in ${span(left)}`, tone: 'soon' };
  const time = new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (new Date(at).toDateString() === new Date(now).toDateString()) return { text: `Due ${time}`, tone: 'later' };
  const day = new Date(at).toLocaleDateString(undefined, left < 6 * DAY ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
  return { text: `Due ${day} ${time}`, tone: 'later' };
}

function span(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MINUTE))} min`;
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} h`;
  return `${Math.round(ms / DAY)} days`;
}

/** Minutes as "45 min", "3 h 20 min" or "60 h". Never days: these are open hours, and a working day is not 24 of them. */
export function duration(minutes: number | null): string {
  if (minutes === null) return 'None yet';
  if (minutes < 1) return 'Under 1 min';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) {
    const m = minutes % 60;
    return `${Math.floor(minutes / 60)} h${m ? ` ${m} min` : ''}`;
  }
  return `${Math.round(minutes / 60).toLocaleString()} h`;
}

export type PeriodId = '7' | '30' | '90' | 'this-month' | 'last-month';
export const PERIODS: { id: PeriodId; label: string }[] = [
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: '90', label: 'Last 90 days' },
  { id: 'this-month', label: 'This month' },
  { id: 'last-month', label: 'Last month' },
];

/** Whole days in the reader's own time zone, from the start of the first to the end of the last. */
export function periodRange(id: PeriodId, now = new Date()): { from: Date; to: Date } {
  const y = now.getFullYear();
  const m = now.getMonth();
  if (id === 'this-month') return { from: new Date(y, m, 1), to: new Date(y, m, now.getDate() + 1) };
  if (id === 'last-month') return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1) };
  return { from: new Date(y, m, now.getDate() + 1 - Number(id)), to: new Date(y, m, now.getDate() + 1) };
}

/** Counts per day, or per week when there are too many days to tell apart. */
export function bucketTimes(series: number[][], from: Date, to: Date): { start: Date; end: Date; counts: number[] }[] {
  const days = Math.round((to.getTime() - from.getTime()) / DAY);
  const step = days > 45 ? 7 : 1;
  const buckets: { start: Date; end: Date; counts: number[] }[] = [];
  for (let d = 0; d < days; d += step) {
    const start = new Date(from.getFullYear(), from.getMonth(), from.getDate() + d);
    const end = new Date(from.getFullYear(), from.getMonth(), from.getDate() + Math.min(d + step, days));
    buckets.push({ start, end, counts: series.map(() => 0) });
  }
  series.forEach((times, s) =>
    times.forEach((t) => {
      const bucket = buckets.find((b) => t >= b.start.getTime() && t < b.end.getTime());
      if (bucket) bucket.counts[s] += 1;
    })
  );
  return buckets;
}
