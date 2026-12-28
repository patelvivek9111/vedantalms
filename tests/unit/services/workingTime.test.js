const { addWorkingDays, addWorkingMinutes, workingMinutesBetween, isTimezone } = require('../../../services/support/workingTime');

const week = (from = '09:00', to = '17:00') => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: d > 0 && d < 6, from, to }));
const kolkata = { timezone: 'Asia/Kolkata', days: week(), holidays: [] };
const add = (from, minutes, hours) => addWorkingMinutes(new Date(from), minutes, hours).toISOString();

describe('working time', () => {
  it('counts inside one day', () => {
    // Monday 10:00 in Kolkata.
    expect(add('2026-12-28T04:30:00Z', 120, kolkata)).toBe('2026-12-28T06:30:00.000Z');
  });
  it('carries on the next working day, and skips the weekend', () => {
    // Friday 16:00 plus 2 hours is Monday 10:00.
    expect(add('2026-12-25T10:30:00Z', 120, kolkata)).toBe('2026-12-28T04:30:00.000Z');
  });
  it('starts at opening time when a request comes in at night', () => {
    expect(add('2026-12-27T20:00:00Z', 60, kolkata)).toBe('2026-12-28T04:30:00.000Z');
  });
  it('skips holidays', () => {
    expect(add('2026-12-25T10:30:00Z', 120, { ...kolkata, holidays: ['2026-12-28'] })).toBe('2026-12-29T04:30:00.000Z');
  });
  it('keeps to the clock across a daylight-saving change', () => {
    const ny = { timezone: 'America/New_York', days: week(), holidays: [] };
    // Friday 16:00 EST plus 2 hours is Monday 10:00 EDT; clocks moved on Sunday.
    expect(add('2026-03-06T21:00:00Z', 120, ny)).toBe('2026-03-09T14:00:00.000Z');
  });
  it('counts every hour when the desk never closes', () => {
    expect(add('2026-12-26T22:00:00Z', 180, { ...kolkata, allDay: true })).toBe('2026-12-27T01:00:00.000Z');
  });
  it('still gives an answer when no day is open', () => {
    expect(add('2026-12-26T22:00:00Z', 60, { ...kolkata, days: week().map((d) => ({ ...d, open: false })) })).toBe('2026-12-26T23:00:00.000Z');
  });
  it('adds whole open days', () => {
    const days = (from, count, hours = kolkata) => addWorkingDays(new Date(from), count, hours).toISOString();
    // Thursday 14:00 plus 2 open days is Monday 14:00, or Tuesday when Monday is a holiday.
    expect(days('2026-12-24T08:30:00Z', 2)).toBe('2026-12-28T08:30:00.000Z');
    expect(days('2026-12-24T08:30:00Z', 2, { ...kolkata, holidays: ['2026-12-28'] })).toBe('2026-12-29T08:30:00.000Z');
    // Closing time on Friday stays closing time.
    expect(days('2026-12-25T11:30:00Z', 1)).toBe('2026-12-28T11:30:00.000Z');
    // A shorter day ends at its own closing time.
    const short = week().map((d, i) => (i === 2 ? { ...d, to: '12:00' } : d));
    expect(days('2026-12-28T08:30:00Z', 1, { ...kolkata, days: short })).toBe('2026-12-29T06:30:00.000Z');
    expect(days('2026-12-26T22:00:00Z', 2, { ...kolkata, allDay: true })).toBe('2026-12-28T22:00:00.000Z');
  });
  it('measures the working time between two moments', () => {
    expect(workingMinutesBetween('2026-12-25T10:30:00Z', '2026-12-28T04:30:00Z', kolkata)).toBe(120);
    expect(workingMinutesBetween('2026-12-26T05:00:00Z', '2026-12-26T09:00:00Z', kolkata)).toBe(0);
    expect(workingMinutesBetween('2026-12-28T06:00:00Z', '2026-12-28T05:00:00Z', kolkata)).toBe(0);
  });
  it('knows real time zones', () => {
    expect(isTimezone('Asia/Kolkata')).toBe(true);
    expect(isTimezone('Mars/Base')).toBe(false);
    expect(isTimezone(undefined)).toBe(false);
  });
});
