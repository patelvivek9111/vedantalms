const { buildPeriodRowsFromPreset } = require('../../../shared/academic/terms.cjs');

const dates = (preset) => buildPeriodRowsFromPreset(preset, 2026).map((p) => [p.startDate, p.endDate]);

it('puts periods after New Year in the second calendar year', () => {
  expect(dates('us_quarters')).toEqual([
    ['2026-08-01', '2026-10-31'],
    ['2026-11-01', '2026-12-31'],
    ['2027-01-01', '2027-03-31'],
    ['2027-04-01', '2027-06-30'],
  ]);
  expect(dates('india_quarters')).toEqual([
    ['2026-04-01', '2026-06-30'],
    ['2026-07-01', '2026-09-30'],
    ['2026-10-01', '2026-12-31'],
    ['2027-01-01', '2027-03-31'],
  ]);
  expect(dates('india_terms')).toEqual([
    ['2026-04-01', '2026-09-30'],
    ['2026-10-01', '2027-03-31'],
  ]);
});
