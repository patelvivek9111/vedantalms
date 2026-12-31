const AcademicTerm = require('../../../models/academicTerm.model');

describe('when enrolment closes', () => {
  const open = (enrollmentCloseDate, at) => AcademicTerm.isEnrollmentOpen({ enrollmentCloseDate }, new Date(at));

  it('stays open for the whole closing day', () => {
    expect(open('2026-12-31', '2026-12-31T13:00:00Z')).toBe(true);
    expect(open('2026-12-31', '2027-01-01T00:00:00Z')).toBe(false);
  });

  it('keeps an exact closing time', () => {
    expect(open('2026-12-31T10:30:00Z', '2026-12-31T10:31:00Z')).toBe(false);
  });
});
