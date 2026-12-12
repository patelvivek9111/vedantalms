import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSidebarConfig } from '@/hooks/useSidebarConfig';

describe('useSidebarConfig Student View nav (P2-T3)', () => {
  const course = {
    sidebarConfig: {
      items: [
        { id: 'overview', visible: true, order: 0 },
        { id: 'assignments', visible: true, order: 1 },
        { id: 'gradebook', visible: true, order: 2 },
        { id: 'rubrics', visible: true, order: 3 },
        { id: 'grades', visible: true, order: 4 },
      ],
      studentVisibility: {
        overview: true,
        assignments: true,
        gradebook: false,
        rubrics: false,
        grades: true,
        syllabus: true,
        modules: true,
        pages: true,
        quizzes: true,
        discussions: true,
        announcements: true,
        polls: true,
        groups: true,
        meetings: true,
        attendance: true,
        students: true,
      },
    },
  };

  it('hides Gradebook and Rubrics while in Student View', () => {
    const { result } = renderHook(() =>
      useSidebarConfig({
        course,
        user: {
          role: 'student',
          isTestStudent: true,
          studentView: { courseId: 'c1' },
        },
      })
    );

    const ids = result.current.filteredNavigationItems.map((i: { id: string }) => i.id);
    expect(ids).toContain('overview');
    expect(ids).toContain('assignments');
    expect(ids).toContain('grades');
    expect(ids).not.toContain('gradebook');
    expect(ids).not.toContain('rubrics');
  });

  it('shows Gradebook for instructor when not in Student View', () => {
    const { result } = renderHook(() =>
      useSidebarConfig({
        course,
        user: { role: 'teacher', isTestStudent: false, studentView: null },
      })
    );
    const ids = result.current.filteredNavigationItems.map((i: { id: string }) => i.id);
    expect(ids).toContain('gradebook');
    expect(ids).not.toContain('grades');
  });
});
