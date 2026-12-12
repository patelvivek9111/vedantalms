/**
 * Frontend Student View flag (Canvas CAP-009). Default OFF until Phase 7.
 */
export function isStudentViewUiEnabled(): boolean {
  const raw = String(import.meta.env.VITE_STUDENT_VIEW ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}
