import { describe, expect, it } from 'vitest';
import {
  resolveLeaveStudentViewPath,
  resolveStudentViewTarget,
} from '../../../src/features/studentView/studentViewTarget';
import { canManageStudentView } from '../../../src/features/studentView/studentViewUi';

const path = (from: string, course = {}) => resolveStudentViewTarget(from, 'c1', course).path;

describe('resolveStudentViewTarget', () => {
  it('stays on the same course tab', () => {
    for (const tab of ['overview', 'discussions', 'modules', 'quizzes', 'students', 'quizwave']) {
      expect(path(`/courses/c1/${tab}`)).toBe(`/courses/c1/${tab}`);
    }
    expect(path('/courses/c1')).toBe('/courses/c1/overview');
  });

  it('opens the nearest student tab from a teacher-only tab', () => {
    expect(path('/courses/c1/gradebook')).toBe('/courses/c1/grades');
    expect(path('/courses/c1/rubrics')).toBe('/courses/c1/assignments');
    expect(path('/courses/c1/sidebar')).toBe('/courses/c1/overview');
  });

  it('opens Overview when the tab is hidden from students', () => {
    const polls = '/courses/c1/polls';
    expect(path(polls, { sidebarConfig: { studentVisibility: { polls: false } } })).toBe('/courses/c1/overview');
    expect(path(polls, { sidebarConfig: { items: [{ id: 'polls', visible: false }] } })).toBe('/courses/c1/overview');
  });

  it('stays on one open item, with its list as the fallback for drafts', () => {
    expect(resolveStudentViewTarget('/courses/c1/threads/t1', 'c1', {})).toEqual({
      path: '/courses/c1/threads/t1',
      checkUrl: '/threads/t1',
      fallbackPath: '/courses/c1/discussions',
    });
    expect(resolveStudentViewTarget('/courses/c1/pages/p1', 'c1', {})).toEqual({
      path: '/courses/c1/pages/p1',
      checkUrl: '/pages/view/p1',
      fallbackPath: '/courses/c1/pages',
    });
    expect(resolveStudentViewTarget('/assignments/a1', 'c1', {})).toEqual({
      path: '/assignments/a1/view',
      checkUrl: '/assignments/a1',
      fallbackPath: '/courses/c1/assignments',
    });
  });
});

describe('canManageStudentView', () => {
  const course = { instructor: { _id: 't1' }, teachingAssistants: ['ta1'] };
  it('lets in the course teacher, its TA and admins only', () => {
    expect(canManageStudentView({ _id: 't1', role: 'teacher' }, course)).toBe(true);
    expect(canManageStudentView({ _id: 'ta1', role: 'teacher' }, course)).toBe(true);
    expect(canManageStudentView({ _id: 'x', role: 'admin' }, course)).toBe(true);
    expect(canManageStudentView({ _id: 't2', role: 'teacher' }, course)).toBe(false);
    expect(canManageStudentView({ _id: 's1', role: 'student' }, course)).toBe(false);
  });
});

describe('resolveLeaveStudentViewPath', () => {
  it('keeps the course page, and opens Gradebook from Grades', () => {
    const leave = (from: string) => resolveLeaveStudentViewPath(from, 'c1');
    expect(leave('/courses/c1/discussions')).toBe('/courses/c1/discussions');
    expect(leave('/courses/c1/threads/t1')).toBe('/courses/c1/threads/t1');
    expect(leave('/assignments/a1/view')).toBe('/assignments/a1/view');
    expect(leave('/courses/c1/grades')).toBe('/courses/c1/gradebook');
    expect(leave('/courses/c1')).toBe('/courses/c1/overview');
    expect(leave('/courses/c2/discussions')).toBe('/courses/c1/overview');
    expect(leave('/dashboard')).toBe('/courses/c1/overview');
  });
});
