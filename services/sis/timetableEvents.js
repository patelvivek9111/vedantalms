/**
 * Turn weekly class periods into dated calendar events.
 * Date-only strings are read as local dates so a Monday stays a Monday.
 */

function localDay(value) {
  if (value instanceof Date) return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function schoolYear(academicYear) {
  const match = /^(\d{4})/.exec(String(academicYear || ''));
  if (!match) return null;
  const year = Number(match[1]);
  return { start: new Date(year, 3, 1), end: new Date(year + 1, 2, 31) };
}

function weekday(date) {
  const js = date.getDay();
  return js === 0 ? 7 : js;
}

function clock(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

function atClock(day, time) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.hours, time.minutes, 0, 0);
}

function stamp(day) {
  const month = String(day.getMonth() + 1).padStart(2, '0');
  const date = String(day.getDate()).padStart(2, '0');
  return `${day.getFullYear()}-${month}-${date}`;
}

function expandTimetableSlots({ schedule, slots, start, end, viewer } = {}) {
  const periods = new Map((schedule?.periods || []).map((period) => [period.index, period]));
  const rangeStart = start ? localDay(start) : null;
  const rangeEnd = end ? localDay(end) : null;
  const bounded = rangeStart && rangeEnd;
  const events = [];

  for (const slot of slots || []) {
    const period = periods.get(slot.periodIndex);
    if (!period || period.isBreak) continue;
    if (Array.isArray(period.days) && period.days.length && !period.days.map(Number).includes(Number(slot.day))) continue;
    const starts = clock(period.start);
    const ends = clock(period.end);
    if (!starts || !ends) continue;

    const window = bounded ? { start: rangeStart, end: rangeEnd } : schoolYear(slot.academicYear);
    if (!window) continue;

    const cursor = new Date(window.start);
    const last = window.end;
    let steps = 0;
    while (cursor <= last && steps < 400) {
      if (weekday(cursor) === Number(slot.day)) {
        const day = new Date(cursor);
        const subject = slot.subject || 'Class';
        const title = viewer === 'teacher'
          ? [slot.classLabel, subject].filter(Boolean).join(' · ')
          : [subject, slot.teacherName].filter(Boolean).join(' · ');
        events.push({
          _id: `class:${slot._id}:${stamp(day)}`,
          title,
          description: slot.teacherName || '',
          location: slot.room || '',
          start: atClock(day, starts),
          end: atClock(day, ends),
          type: 'Class',
          source: 'timetable',
          readOnly: true,
        });
      }
      cursor.setDate(cursor.getDate() + 1);
      steps += 1;
    }
  }

  return events;
}

module.exports = { expandTimetableSlots };
