import { describe, expect, it, vi, afterEach } from 'vitest';

describe('student view FE flags (P2-T5)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('is disabled by default', async () => {
    vi.stubEnv('VITE_STUDENT_VIEW', '');
    const { isStudentViewUiEnabled } = await import('../../../src/features/studentView/flags');
    expect(isStudentViewUiEnabled()).toBe(false);
  });

  it('enables when VITE_STUDENT_VIEW=true', async () => {
    vi.stubEnv('VITE_STUDENT_VIEW', 'true');
    const { isStudentViewUiEnabled } = await import('../../../src/features/studentView/flags');
    expect(isStudentViewUiEnabled()).toBe(true);
  });

  it('hides View as Student control when flag is off', async () => {
    const { canShowViewAsStudentControl } = await import(
      '../../../src/features/studentView/studentViewUi'
    );
    expect(
      canShowViewAsStudentControl({
        flagEnabled: false,
        canManageCourse: true,
        isStudentViewActive: false,
      })
    ).toBe(false);
  });
});
