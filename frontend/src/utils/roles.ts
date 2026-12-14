/**
 * School role catalogue (mirrors utils/roles.js on the backend).
 * A school has six roles; extra duties are per-person switches, not roles.
 */

export const SCHOOL_ROLES = ['admin', 'registrar', 'accountant', 'teacher', 'student', 'parent'] as const;
export type SchoolRole = (typeof SCHOOL_ROLES)[number];

export const ROLE_LABELS: Record<SchoolRole, string> = {
  admin: 'School admin',
  registrar: 'Office staff',
  accountant: 'Accountant',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
};

/** Retired roles that some accounts still hold, and the school role each becomes. */
export const LEGACY_ROLE_TARGETS: Record<string, SchoolRole> = {
  teaching_assistant: 'teacher',
  department_admin: 'admin',
  designer: 'teacher',
  observer: 'parent',
};

/** Roles whose screens have not shipped yet; admins cannot give them out from the app. */
export const PRE_RELEASE_ROLES: readonly SchoolRole[] = ['accountant', 'parent'];

/** Roles an admin can pick today, in display order. */
export const ASSIGNABLE_ROLES: readonly SchoolRole[] = SCHOOL_ROLES.filter(
  (r) => !PRE_RELEASE_ROLES.includes(r)
);

export function isSchoolRole(role: string | null | undefined): role is SchoolRole {
  return (SCHOOL_ROLES as readonly string[]).includes(String(role || ''));
}

export function isLegacyRole(role: string | null | undefined): boolean {
  return Object.prototype.hasOwnProperty.call(LEGACY_ROLE_TARGETS, String(role || ''));
}

/** Display name for any role, including retired ones (shown as their new role). */
export function roleLabel(role: string | null | undefined): string {
  const r = String(role || '');
  if (isSchoolRole(r)) return ROLE_LABELS[r];
  if (isLegacyRole(r)) return ROLE_LABELS[LEGACY_ROLE_TARGETS[r]];
  return r;
}
