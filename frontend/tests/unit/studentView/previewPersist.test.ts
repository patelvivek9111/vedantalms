import { describe, expect, it } from 'vitest';
import { canPersistAssignmentSubmission } from '../../../src/features/studentView/studentViewUi';
import {
  STUDENT_PREVIEW_LABEL,
  STUDENT_VIEW_BANNER_TITLE,
} from '../../../src/features/studentView/limits';

describe('assignment preview vs Student View (P6-T3)', () => {
  it('instructor studentPreview does not persist', () => {
    expect(
      canPersistAssignmentSubmission({ role: 'teacher' }, true)
    ).toBe(false);
    expect(
      canPersistAssignmentSubmission({ role: 'admin' }, true)
    ).toBe(false);
  });

  it('real student / SV act-as (role student) can persist when not in preview query mode', () => {
    expect(
      canPersistAssignmentSubmission({ role: 'student' }, false)
    ).toBe(true);
    expect(
      canPersistAssignmentSubmission(
        { role: 'student', isTestStudent: true } as { role: string },
        false
      )
    ).toBe(true);
  });

  it('labels distinguish preview from full Student View', () => {
    expect(STUDENT_PREVIEW_LABEL).toBe('Student preview');
    expect(STUDENT_VIEW_BANNER_TITLE).toContain('Test Student');
    expect(STUDENT_PREVIEW_LABEL).not.toEqual(STUDENT_VIEW_BANNER_TITLE);
  });
});
