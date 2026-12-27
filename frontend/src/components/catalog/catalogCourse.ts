export interface CatalogCourse {
  _id: string;
  title: string;
  description?: string;
  instructor?: { _id?: string; firstName?: string; lastName?: string } | null;
  published?: boolean;
  operationalStatus?: string;
  defaultColor?: string;
  catalog?: {
    subject?: string;
    description?: string;
    prerequisites?: string[];
    maxStudents?: number;
    creditHours?: number;
    courseCode?: string;
    enrollmentDeadline?: string;
    startDate?: string;
    endDate?: string;
    tags?: string[];
    allowTeacherEnrollment?: boolean;
  };
  studentCount?: number;
  waitlistCount?: number;
  isEnrolled?: boolean;
  isOnWaitlist?: boolean;
  hasEnrollmentRequest?: boolean;
  waitlistPosition?: number | null;
}

type Viewer = { _id?: string; role?: string } | null | undefined;

const DAY = 24 * 60 * 60 * 1000;

export const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;
export const courseColor = (course: CatalogCourse) => course.defaultColor || '#556B2F';
export const courseName = (course: CatalogCourse) => course.catalog?.courseCode || course.title;
export const courseSummary = (course: CatalogCourse) => course.catalog?.description || course.description || '';
export const instructorName = (course: CatalogCourse) =>
  [course.instructor?.firstName, course.instructor?.lastName].filter(Boolean).join(' ') || 'Instructor not set';

export const subjectOf = (course: CatalogCourse) => course.catalog?.subject?.trim() || 'Other';

/** "Mathematics, 4 credits" */
export const subjectLine = (course: CatalogCourse) =>
  [course.catalog?.subject, course.catalog?.creditHours ? count(course.catalog.creditHours, 'credit') : '']
    .filter(Boolean)
    .join(', ');

/** Course dates are saved as midnight UTC, so they are read in UTC to keep the same day everywhere. */
export const courseDate = (value?: string) =>
  value
    ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : '';

export const enrolledLine = (course: CatalogCourse) => {
  const enrolled = course.studentCount ?? 0;
  const max = course.catalog?.maxStudents ?? 0;
  if (max > 0 && enrolled > max) return `${count(enrolled, 'student')}, limit ${max}`;
  return max > 0 ? `${enrolled} of ${max} places filled` : `${count(enrolled, 'student')} enrolled`;
};

export const isFull = (course: CatalogCourse) => {
  const max = course.catalog?.maxStudents ?? 0;
  return max > 0 && (course.studentCount ?? 0) >= max;
};

/** The whole deadline day still counts, as on the server. */
export const isClosed = (course: CatalogCourse, now = Date.now()) => {
  const deadline = course.catalog?.enrollmentDeadline;
  return Boolean(deadline) && now >= new Date(deadline!).getTime() + DAY;
};

export const isInstructor = (course: CatalogCourse, viewer: Viewer) =>
  Boolean(viewer?._id) && String(course.instructor?._id) === String(viewer!._id);

/** Archived courses are left out, and students don't see unpublished ones unless they are already in them. */
export const isListed = (course: CatalogCourse, viewer: Viewer) => {
  if (course.isEnrolled || course.isOnWaitlist) return true;
  if (course.operationalStatus === 'archived') return false;
  return course.published !== false || viewer?.role === 'teacher' || viewer?.role === 'admin';
};

export type JoinAction = 'enroll' | 'waitlist' | 'override' | null;

/** What the viewer can do about joining; null when there is nothing to do. */
export const joinAction = (course: CatalogCourse, viewer: Viewer): JoinAction => {
  if (course.isEnrolled || course.isOnWaitlist || course.hasEnrollmentRequest) return null;
  if (isInstructor(course, viewer) || isClosed(course)) return null;
  const teacher = viewer?.role === 'teacher';
  if (teacher && !course.catalog?.allowTeacherEnrollment) return null;
  if (!isFull(course)) return 'enroll';
  return teacher ? 'override' : 'waitlist';
};

/** The one thing worth saying about a course on its card, if any. */
export const courseStatus = (course: CatalogCourse, viewer: Viewer) => {
  if (course.isEnrolled) return 'Enrolled';
  if (isInstructor(course, viewer)) return 'You teach this';
  if (course.isOnWaitlist) return course.waitlistPosition ? `Number ${course.waitlistPosition} on the waitlist` : 'On the waitlist';
  if (course.hasEnrollmentRequest) return 'Waiting for approval';
  if (course.published === false) return 'Not published';
  if (isClosed(course)) return 'Enrollment closed';
  if (isFull(course)) return 'Full';
  return '';
};
