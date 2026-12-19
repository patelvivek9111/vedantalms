const { periodRunsOnDay, periodDays } = require('../../../services/sis/classes.service');

describe('bell schedule period days', () => {
  const schedule = { days: [1, 2, 3, 4, 5, 6] };

  it('runs on every school day when period.days is empty', () => {
    const period = { index: 0, start: '08:00', end: '08:40' };
    expect(periodDays(schedule, period)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(periodRunsOnDay(schedule, period, 6)).toBe(true);
  });

  it('limits a period to weekdays only', () => {
    const period = { index: 7, start: '13:00', end: '13:40', days: [1, 2, 3, 4, 5] };
    expect(periodRunsOnDay(schedule, period, 5)).toBe(true);
    expect(periodRunsOnDay(schedule, period, 6)).toBe(false);
  });
});
