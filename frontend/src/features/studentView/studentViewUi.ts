import { normalizeMongoIdRef } from '../../utils/mongoId';

/**
 * Assignment ?studentPreview=1 never persists — only real student (incl. SV act-as) submits.
 * Instructor preview keeps role=teacher, so this returns false.
 */
export function canPersistAssignmentSubmission(
  user: { role?: string | null } | null | undefined,
  studentPreviewMode: boolean
): boolean {
  if (!user || String(user.role || '').toLowerCase() !== 'student') return false;
  if (studentPreviewMode) return false;
  return true;
}

export type StudentViewClaimLike = {
  courseId?: string | null;
  testStudentUserId?: string | null;
  instructorUserId?: string | null;
  sessionId?: string | null;
} | null | undefined;

export type StudentViewUserLike = {
  role?: string | null;
  isTestStudent?: boolean | null;
  studentView?: StudentViewClaimLike;
} | null | undefined;

/** True when the current session is Student View for the given course. */
export function isStudentViewActiveForCourse(
  user: StudentViewUserLike,
  courseId: string | null | undefined
): boolean {
  if (!user?.isTestStudent || !user.studentView?.courseId || !courseId) return false;
  return String(user.studentView.courseId) === String(courseId);
}

/** Course teacher, course TA or admin. Same people the API lets in. */
export function canManageStudentView(
  user: { _id?: string; role?: string | null } | null | undefined,
  course: { instructor?: unknown; teachingAssistants?: unknown } | null | undefined
): boolean {
  const userId = normalizeMongoIdRef(user?._id);
  if (!user || !course || !userId) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'teacher' && normalizeMongoIdRef(course.instructor) === userId) return true;
  return (
    Array.isArray(course.teachingAssistants) &&
    course.teachingAssistants.some((ta) => normalizeMongoIdRef(ta) === userId)
  );
}

/** Show "View as Student" only when FE flag is on, user is staff, and not already in SV. */
export function canShowViewAsStudentControl(options: {
  flagEnabled: boolean;
  canManageCourse: boolean;
  isStudentViewActive: boolean;
}): boolean {
  return Boolean(options.flagEnabled && options.canManageCourse && !options.isStudentViewActive);
}

/**
 * When Student View is active on an unpublished course, return the unavailable body copy.
 * Banner should remain visible separately.
 */
export function studentViewUnpublishedMessage(
  isStudentViewActive: boolean,
  coursePublished: boolean | null | undefined
): string | null {
  if (!isStudentViewActive) return null;
  if (coursePublished) return null;
  return 'This course is not yet available to students.';
}

/** Instructor-only nav item ids that must never appear while acting as a student. */
export const INSTRUCTOR_ONLY_NAV_IDS = new Set(['gradebook', 'rubrics', 'sidebar']);

export function filterNavForStudentView<T extends { id: string; roles?: string[] }>(
  items: T[],
  user: StudentViewUserLike
): T[] {
  const role = String(user?.role || '').toLowerCase();
  const inStudentView = Boolean(user?.isTestStudent && user?.studentView);
  return items.filter((item) => {
    if (inStudentView || role === 'student') {
      if (INSTRUCTOR_ONLY_NAV_IDS.has(item.id)) return false;
      if (item.roles?.length) {
        const allowed = item.roles.map((r) => String(r).toLowerCase());
        if (!allowed.includes('student') && !allowed.includes(role)) return false;
      }
    }
    return true;
  });
}
