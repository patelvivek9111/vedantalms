import { DEFAULT_SIDEBAR_STUDENT_VISIBILITY } from '../../constants/sidebarConfigDefaults';
import { INSTRUCTOR_ONLY_NAV_IDS } from './studentViewUi';

export type StudentViewCourseLike = {
  sidebarConfig?: {
    items?: Array<{ id: string; visible?: boolean }>;
    studentVisibility?: Record<string, boolean | undefined>;
  } | null;
} | null | undefined;

export type StudentViewTarget = {
  /** The page Student View should open on. */
  path: string;
  /** API call that fails when a student may not see that page, such as a draft. */
  checkUrl?: string;
  /** Where to go when that check fails. */
  fallbackPath: string;
};

/** Teacher-only tabs and the student tab closest to each. */
const STUDENT_SECTION_FOR: Record<string, string> = {
  gradebook: 'grades',
  rubrics: 'assignments',
};

function sectionPath(course: StudentViewCourseLike, courseId: string, section: string): string {
  const wanted = STUDENT_SECTION_FOR[section] ?? section;
  const config = course?.sidebarConfig;
  const hiddenForAll = config?.items?.some((i) => i.id === wanted && i.visible === false);
  const shownToStudents = { ...DEFAULT_SIDEBAR_STUDENT_VISIBILITY, ...config?.studentVisibility }[wanted];
  const open = shownToStudents && !hiddenForAll && !INSTRUCTOR_ONLY_NAV_IDS.has(wanted);
  return `/courses/${courseId}/${open ? wanted : 'overview'}`;
}

/** Match the teacher's current page to the same page, or the nearest one, for a student. */
export function resolveStudentViewTarget(
  pathname: string,
  courseId: string,
  course: StudentViewCourseLike
): StudentViewTarget {
  const [root, id, kind, itemId] = pathname.split('/').filter(Boolean);

  if (root === 'assignments' && id) {
    return {
      path: `/assignments/${id}/view`,
      checkUrl: `/assignments/${id}`,
      fallbackPath: sectionPath(course, courseId, 'assignments'),
    };
  }
  if (root === 'courses' && itemId && kind === 'threads') {
    return {
      path: `/courses/${courseId}/threads/${itemId}`,
      checkUrl: `/threads/${itemId}`,
      fallbackPath: sectionPath(course, courseId, 'discussions'),
    };
  }
  if (root === 'courses' && itemId && kind === 'pages') {
    return {
      path: `/courses/${courseId}/pages/${itemId}`,
      checkUrl: `/pages/view/${itemId}`,
      fallbackPath: sectionPath(course, courseId, 'pages'),
    };
  }

  const path = sectionPath(course, courseId, (root === 'courses' && kind) || 'overview');
  return { path, fallbackPath: path };
}

/** Teachers can open every course page a student can, so leaving stays put. */
export function resolveLeaveStudentViewPath(pathname: string, courseId: string): string {
  const [root, id, section] = pathname.split('/').filter(Boolean);
  if (root === 'assignments' && id) return `/assignments/${id}/view`;
  if (root === 'courses' && id === courseId && section) {
    return section === 'grades' ? `/courses/${courseId}/gradebook` : pathname;
  }
  return `/courses/${courseId}/overview`;
}
