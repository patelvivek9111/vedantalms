const { parseBool, isStudentViewEnabled } = require('../../../services/studentView/flags.service');

describe('studentView flags (Phase 0)', () => {
  const prev = process.env.STUDENT_VIEW_ENABLED;

  afterEach(() => {
    if (prev == null) delete process.env.STUDENT_VIEW_ENABLED;
    else process.env.STUDENT_VIEW_ENABLED = prev;
  });

  it('defaults Student View platform flag to disabled when unset (P0-T1)', () => {
    delete process.env.STUDENT_VIEW_ENABLED;
    expect(isStudentViewEnabled()).toBe(false);
  });

  it('respects explicit true/false', () => {
    process.env.STUDENT_VIEW_ENABLED = 'true';
    expect(isStudentViewEnabled()).toBe(true);
    process.env.STUDENT_VIEW_ENABLED = '0';
    expect(isStudentViewEnabled()).toBe(false);
  });

  it('parseBool handles common truthy/falsy strings', () => {
    expect(parseBool('true')).toBe(true);
    expect(parseBool('yes')).toBe(true);
    expect(parseBool('0')).toBe(false);
    expect(parseBool(undefined, true)).toBe(true);
  });
});
