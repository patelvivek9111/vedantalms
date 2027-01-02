import api from '../services/api';
import { markPrefetch } from './requestCache';

/** Ask for something the next page will need. Nobody waits for it, and a failure is left to the page itself. */
export function prefetch(...urls: string[]) {
  for (const url of urls) void api.get(url, markPrefetch()).catch(() => {});
}

const loadCoursePage = () => void import('../components/course/CourseDetail').catch(() => {});

/** What every course page opens with. */
export function prefetchCourse(courseId: string) {
  loadCoursePage();
  prefetch(`/courses/${courseId}`, `/modules/${courseId}`, `/assignments/course/${courseId}/module-assignments`);
}

/** Load the code of the course page once the browser has nothing else to do. */
export function prepareCoursePage() {
  if ('requestIdleCallback' in window) window.requestIdleCallback(loadCoursePage, { timeout: 4000 });
  else setTimeout(loadCoursePage, 1500);
}

const HOVER_MS = 80;

/** Spread on a link or card that opens a course: loading starts when the pointer rests on it or a finger touches it. */
export function courseLinkHandlers(courseId: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = () => prefetchCourse(courseId);
  return {
    onPointerEnter: (event: { pointerType?: string }) => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(timer);
      timer = setTimeout(start, HOVER_MS);
    },
    onPointerLeave: () => clearTimeout(timer),
    onPointerDown: () => {
      clearTimeout(timer);
      start();
    },
  };
}

const LAST_ROLE_KEY = 'lms:lastRole';

/** Remembers only that someone with this role was signed in here, so the next visit can load ahead. */
export function rememberRole(role: string | null) {
  try {
    if (role) localStorage.setItem(LAST_ROLE_KEY, role);
    else localStorage.removeItem(LAST_ROLE_KEY);
  } catch {
    /* storage is blocked: nothing loads ahead */
  }
}

/** While the server checks who is signed in, already load what the page needs for the role of last time. */
export function prefetchWhileSigningIn() {
  let role: string | null = null;
  try {
    role = localStorage.getItem(LAST_ROLE_KEY);
  } catch {
    return;
  }
  if (!role) return;
  prefetch('/users/me/preferences');
  if (['student', 'teacher', 'admin', 'teaching_assistant'].includes(role)) prefetch('/courses');
  const course = /^\/courses\/([a-f0-9]{24})(\/|$)/i.exec(window.location.pathname);
  if (course) prefetchCourse(course[1]);
}
