import { describe, it, expect } from 'vitest';
import { dayText, fieldRows, pathText, valueText, words } from '@/utils/plainText';

describe('plain text for saved codes and values', () => {
  it('puts codes and field names into words', () => {
    expect(['legal_hold', 'previousSchool', 'FINALIZED', 'registrar.hold.placed', 'migration_tc', 'registrar.sis.batch_applied', undefined].map(words)).toEqual(['Legal hold', 'Previous school', 'Finalized', 'Hold placed', 'Migration TC', 'SIS batch applied', '']);
    expect(pathText('missingAssignment.applyMode')).toBe('Missing assignment, apply mode');
  });

  it('shows values and dates the way people read them', () => {
    expect(dayText('2026-04-02')).toBe('2 Apr 2026');
    expect([null, true, 0, 'count_as_zero', 'student_1@school.edu', ['a', 'b']].map(valueText)).toEqual(['(blank)', 'Yes', '0', 'Count as zero', 'student_1@school.edu', 'a, b']);
  });

  it('opens up a saved record and leaves its ids out', () => {
    expect(fieldRows({ _id: '65f0c0c0c0c0c0c0c0c0c0c0', owner: '65f0c0c0c0c0c0c0c0c0c0c0', late: { allowed: false }, scale: [{ letter: 'A', min: 90 }, { letter: 'B', min: 80 }] })).toEqual([
      { label: 'Late, allowed', text: 'No' },
      { label: 'Scale', text: 'Letter: A, Min: 90; Letter: B, Min: 80' },
    ]);
  });
});
