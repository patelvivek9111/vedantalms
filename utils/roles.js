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

/** API path prefixes a pre-release role may call. The support routes check access per request. */
const PRE_RELEASE_ALLOWED_PREFIXES = Object.freeze(['/api/auth', '/api/app', '/api/notifications', '/api/support']);

/** Extra prefixes per role, as each role's own app ships. Parents get only the parent app API; accountants the fees desk, the money side of school insights, payroll and the books. */
const PRE_RELEASE_ROLE_PREFIXES = Object.freeze({ parent: Object.freeze(['/api/parent']), accountant: Object.freeze(['/api/fees', '/api/sis/insights', '/api/hr', '/api/accounts']) });

/**
 * Extra duties a school admin can switch on for a person. They never create a new role.
 * `assistant` and `course_designer` carry the old teaching_assistant / designer limits.
 */
const DUTIES = Object.freeze([
  'assistant', // Teacher with assistant limits (was teaching_assistant)
  'course_designer', // Teacher who builds course content (was designer)
  'class_teacher',
  'exam_coordinator',
  'transport',
  'librarian',
  'hostel_warden',
  'counsellor',
  'hr',
]);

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

function hasDuty(user, duty) {
  return Array.isArray(user?.duties) && user.duties.includes(duty);
}

/** A teacher with assistant limits: the old teaching_assistant role, or a Teacher with the assistant duty. */
function isAssistant(user) {
  if (!user) return false;
  return user.role === 'teaching_assistant' || (user.role === 'teacher' && hasDuty(user, 'assistant'));
}

/**
 * Office staff limited to one branch or department: the old department_admin role, or
 * Office staff (registrar) with a branchAccountId.
 */
function isBranchLimited(user) {
  if (!user) return false;
  return user.role === 'department_admin' || (user.role === 'registrar' && Boolean(user.branchAccountId));
}

/** The account subtree a branch-limited person is held to (null when not limited). */
function branchScopeAccountId(user) {
  if (!isBranchLimited(user)) return null;
  return user.branchAccountId || user.accountId || null;
}

/** A Teacher with full teacher rights (not an assistant). */
function isFullTeacher(user) {
  return Boolean(user) && user.role === 'teacher' && !isAssistant(user);
}

/** Office staff for the whole school (not branch-limited). */
function isFullOffice(user) {
  return Boolean(user) && user.role === 'registrar' && !isBranchLimited(user);
}

/**
 * The role whose permission set applies to this person. Accounts moved off a retired role
 * keep exactly the permissions they had, through their duty or branch limit.
 */
function permissionRole(user) {
  if (!user) return null;
  if (isAssistant(user)) return 'teaching_assistant';
  if (isBranchLimited(user)) return 'department_admin';
  return user.role || null;
}

function isPathAllowedForPreReleaseRole(path, role) {
  const p = String(path || '').split('?')[0];
  const prefixes = [...PRE_RELEASE_ALLOWED_PREFIXES, ...(PRE_RELEASE_ROLE_PREFIXES[role] || [])];
  return prefixes.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

module.exports = {
  SCHOOL_ROLES,
  ROLE_LABELS,
  LEGACY_ROLE_TARGETS,
  LEGACY_ROLES,
  PRE_RELEASE_ROLES,
  PRE_RELEASE_ALLOWED_PREFIXES,
  PRE_RELEASE_ROLE_PREFIXES,
  PLATFORM_ROLE,
  isSchoolRole,
  isLegacyRole,
  isPreReleaseRole,
  legacyRoleTarget,
  roleLabel,
  isPathAllowedForPreReleaseRole,
  DUTIES,
  hasDuty,
  isAssistant,
  isBranchLimited,
  branchScopeAccountId,
  isFullTeacher,
  isFullOffice,
  permissionRole,
};
