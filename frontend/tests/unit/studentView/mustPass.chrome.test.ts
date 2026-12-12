import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  canShowViewAsStudentControl,
  filterNavForStudentView,
  studentViewUnpublishedMessage,
} from '../../../src/features/studentView/studentViewUi';

describe('Student View FE must-pass chrome (MP-1, MP-4, MP-5, MP-11)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('MP-1 / MP-5: Gradebook/Settings-like ids hidden in SV; grades kept', () => {
    const items = [
      { id: 'overview' },
      { id: 'gradebook', roles: ['teacher', 'admin'] },
      { id: 'rubrics', roles: ['teacher', 'admin'] },
      { id: 'sidebar' },
      { id: 'grades', roles: ['student'] },
    ];
    const filtered = filterNavForStudentView(items, {
      role: 'student',
      isTestStudent: true,
      studentView: { courseId: 'c1' },
    });
    expect(filtered.map((i) => i.id)).toEqual(['overview', 'grades']);
  });

  it('MP-4: unpublished course shows unavailable message in SV', () => {
    expect(studentViewUnpublishedMessage(true, false)).toMatch(/not yet available/i);
    expect(studentViewUnpublishedMessage(true, true)).toBeNull();
  });

  it('MP-11: flag off hides View as Student control', async () => {
    vi.stubEnv('VITE_STUDENT_VIEW', 'false');
    const { isStudentViewUiEnabled } = await import('../../../src/features/studentView/flags');
    expect(isStudentViewUiEnabled()).toBe(false);
    expect(
      canShowViewAsStudentControl({
        flagEnabled: false,
        canManageCourse: true,
        isStudentViewActive: false,
      })
    ).toBe(false);
  });

  it('MP-2 chrome: after leave (not in SV) View as Student can show when flag on', () => {
    expect(
      canShowViewAsStudentControl({
        flagEnabled: true,
        canManageCourse: true,
        isStudentViewActive: false,
      })
    ).toBe(true);
  });
});
