/**
 * Working-hours arithmetic for help desks. A desk's hours are
 * `{ timezone, allDay, days: [{ open, from, to }] (Sunday first), holidays: ['YYYY-MM-DD'] }`.
 */
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Stops the search when a desk has no open days at all. */
const MAX_DAYS = 400;

const formatters = new Map();
function formatterFor(timezone) {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formatters.set(timezone, f);
  }
  return f;
}

function isTimezone(value) {
  try {
    formatterFor(String(value));
    return Boolean(value);
  } catch {
    return false;
  }
}

/** The wall clock in a time zone, written as if it were UTC. */
function wallClock(ms, timezone) {
  const p = {};
  for (const { type, value } of formatterFor(timezone).formatToParts(ms)) p[type] = Number(value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

function toInstant(wall, timezone) {
  const first = wall - (wallClock(wall, timezone) - wall);
  // The second pass settles times next to a daylight-saving change.
  return first - (wallClock(first, timezone) - wall);
}

const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Open periods from `start` on, one per working day. */
function* openPeriods(start, hours) {
  const first = Math.floor(wallClock(start, hours.timezone) / DAY) * DAY;
  const holidays = new Set(hours.holidays || []);
  for (let i = 0; i < MAX_DAYS; i += 1) {
    const midnight = first + i * DAY;
    const day = hours.days[new Date(midnight).getUTCDay()];
    if (day?.open && !holidays.has(new Date(midnight).toISOString().slice(0, 10))) {
      yield [
        toInstant(midnight + minutesOf(day.from) * MINUTE, hours.timezone),
        toInstant(midnight + minutesOf(day.to) * MINUTE, hours.timezone),
      ];
    }
  }
}

/** The moment `minutes` of working time after `from` have passed. */
function addWorkingMinutes(from, minutes, hours) {
  const start = new Date(from).getTime();
  let left = minutes * MINUTE;
  if (hours.allDay) return new Date(start + left);
  for (const [open, close] of openPeriods(start, hours)) {
    const begin = Math.max(open, start);
    if (close <= begin) continue;
    if (close - begin >= left) return new Date(begin + left);
    left -= close - begin;
  }
  return new Date(start + minutes * MINUTE);
}

/** The same time of day `count` open days after `from`, or closing time when that day closes earlier. */
function addWorkingDays(from, count, hours) {
  const start = new Date(from).getTime();
  if (hours.allDay) return new Date(start + count * DAY);
  let passed = -1;
  let intoDay = 0;
  for (const [open, close] of openPeriods(start, hours)) {
    if (close < start) continue;
    passed += 1;
    if (passed === 0) intoDay = Math.max(0, start - open);
    if (passed === count) return new Date(Math.min(close, open + intoDay));
  }
  return new Date(start + count * DAY);
}

/** Whole working minutes between two moments. */
function workingMinutesBetween(from, to, hours) {
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  if (end <= start) return 0;
  if (hours.allDay) return Math.round((end - start) / MINUTE);
  let total = 0;
  for (const [open, close] of openPeriods(start, hours)) {
    if (open >= end) break;
    total += Math.max(0, Math.min(close, end) - Math.max(open, start));
  }
  return Math.round(total / MINUTE);
}

module.exports = { addWorkingMinutes, addWorkingDays, workingMinutesBetween, isTimezone, minutesOf };
