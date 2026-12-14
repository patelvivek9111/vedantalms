'use strict';

/**
 * School role catalogue.
 *
 * A school has exactly six roles. Extra duties (class teacher, librarian,
 * transport, exam coordinator, ...) are permissions switched on per person,
 * not new roles.
 *
 * Legacy roles still exist on some accounts. They keep working until each
 * account is moved to its new role (see scripts/reportLegacyRoles.js), but
 * they can no longer be given to anyone.
 */

const SCHOOL_ROLES = Object.freeze([
  'admin', // School admin: principal or owner, sees and controls everything
  'registrar', // Office staff: admissions, records, attendance, certificates
  'accountant', // Accountant: fees, receipts, accounts, payroll
  'teacher', // Teacher: classes, marks, report cards
  'student', // Student: app access only
  'parent', // Parent: app access only, own children only
]);

const ROLE_LABELS = Object.freeze({
  admin: 'School admin',
  registrar: 'Office staff',
  accountant: 'Accountant',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
});

/** Legacy role -> the school role it becomes. */
const LEGACY_ROLE_TARGETS = Object.freeze({
  teaching_assistant: 'teacher',
  department_admin: 'admin',
  designer: 'teacher',
  observer: 'parent',
});

const LEGACY_ROLES = Object.freeze(Object.keys(LEGACY_ROLE_TARGETS));

/**
 * Roles whose features have not shipped yet. Their accounts can sign in and
 * manage their own profile and notifications, and nothing else, so they can
 * never fall through role checks written as "anyone who is not a student".
 */
const PRE_RELEASE_ROLES = Object.freeze(['accountant', 'parent']);

/** API path prefixes a pre-release role may call. */
const PRE_RELEASE_ALLOWED_PREFIXES = Object.freeze(['/api/auth', '/api/notifications']);

/** MySl8te's own support role. Never a school role and never assignable by a school. */
const PLATFORM_ROLE = 'platform_admin';

function isSchoolRole(role) {
  return SCHOOL_ROLES.includes(role);
}

function isLegacyRole(role) {
  return LEGACY_ROLES.includes(role);
}

function isPreReleaseRole(role) {
  return PRE_RELEASE_ROLES.includes(role);
}

function legacyRoleTarget(role) {
  return LEGACY_ROLE_TARGETS[role] || null;
}

function roleLabel(role) {
  if (ROLE_LABELS[role]) return ROLE_LABELS[role];
  const target = legacyRoleTarget(role);
  if (target) return ROLE_LABELS[target];
  return role ? String(role) : '';
}

function isPathAllowedForPreReleaseRole(path) {
  const p = String(path || '').split('?')[0];
  return PRE_RELEASE_ALLOWED_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

module.exports = {
  SCHOOL_ROLES,
  ROLE_LABELS,
  LEGACY_ROLE_TARGETS,
  LEGACY_ROLES,
  PRE_RELEASE_ROLES,
  PRE_RELEASE_ALLOWED_PREFIXES,
  PLATFORM_ROLE,
  isSchoolRole,
  isLegacyRole,
  isPreReleaseRole,
  legacyRoleTarget,
  roleLabel,
  isPathAllowedForPreReleaseRole,
};
