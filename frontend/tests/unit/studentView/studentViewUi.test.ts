import { describe, expect, it } from 'vitest';
import {
  canShowViewAsStudentControl,
  filterNavForStudentView,
  isStudentViewActiveForCourse,
  studentViewUnpublishedMessage,
} from '../../../src/features/studentView/studentViewUi';

describe('studentViewUi helpers', () => {
  it('detects active Student View for matching course (P2-T1 support)', () => {
    expect(
      isStudentViewActiveForCourse(
        {
          isTestStudent: true,
          studentView: { courseId: 'c1' },
        },
        'c1'
      )
    ).toBe(true);
    expect(
      isStudentViewActiveForCourse(
        {
          isTestStudent: true,
          studentView: { courseId: 'c1' },
        },
        'c2'
      )
    ).toBe(false);
  });

  it('shows View as Student only for staff when flag on and not in SV', () => {
    expect(
      canShowViewAsStudentControl({
        flagEnabled: true,
        canManageCourse: true,
        isStudentViewActive: false,
      })
    ).toBe(true);
    expect(
      canShowViewAsStudentControl({
        flagEnabled: true,
        canManageCourse: true,
        isStudentViewActive: true,
      })
    ).toBe(false);
  });

  it('returns unavailable copy for unpublished course in SV (P2-T4)', () => {
    expect(studentViewUnpublishedMessage(true, false)).toBe(
      'This course is not yet available to students.'
    );
    expect(studentViewUnpublishedMessage(true, true)).toBeNull();
    expect(studentViewUnpublishedMessage(false, false)).toBeNull();
  });

  it('hides instructor-only nav ids in Student View (P2-T3)', () => {
    const items = [
      { id: 'overview', label: 'Overview' },
      { id: 'gradebook', label: 'Gradebook', roles: ['teacher', 'admin'] },
      { id: 'rubrics', label: 'Rubrics', roles: ['teacher', 'admin'] },
      { id: 'grades', label: 'Grades', roles: ['student'] },
      { id: 'sidebar', label: 'Settings' },
    ];
    const filtered = filterNavForStudentView(items, {
      role: 'student',
      isTestStudent: true,
      studentView: { courseId: 'c1' },
    });
    expect(filtered.map((i) => i.id)).toEqual(['overview', 'grades']);
  });
});
