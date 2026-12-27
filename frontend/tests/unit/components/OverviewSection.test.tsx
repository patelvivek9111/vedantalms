import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const navigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});
vi.mock('@/contexts/CourseContext', () => ({ useCourse: () => ({ deleteCourse: vi.fn() }) }));
vi.mock('@/components/course/CourseEnrollmentQrCard', () => ({ default: () => <div>Course join QR</div> }));
vi.mock('@/components/announcements/LatestAnnouncements', () => ({ default: () => <div>Latest announcements</div> }));
vi.mock('@/utils/fetchGradebookColumnItems', () => ({
  fetchGradebookColumnItems: vi.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }, { id: 'c' }]),
}));
vi.mock('@/utils/authToken', () => ({ getMemoryAuthToken: () => 'token' }));

import OverviewSection from '@/components/course/OverviewSection';

const course = {
  _id: 'c1',
  title: 'Mathematics 8',
  catalog: { courseCode: 'DEMO-MATH8-IN-2026' },
  instructor: { firstName: 'Radha', lastName: 'Krishna' },
  published: true,
  students: [{ _id: 's1' }, { _id: 's2' }],
  overviewConfig: { showLatestAnnouncements: true, numberOfAnnouncements: 3 },
};
const modules = [{ _id: 'm1', assignments: [{ _id: 'a1' }] }];

const show = (props: Record<string, unknown> = {}) =>
  render(
    <MemoryRouter>
      <OverviewSection
        course={course}
        modules={modules}
        isInstructor
        isAdmin={false}
        publishError={null}
        publishingCourse={false}
        handleToggleCoursePublish={vi.fn()}
        courseId="c1"
        setShowOverviewConfigModal={vi.fn()}
        setShowSidebarConfigModal={vi.fn()}
        setActiveSection={vi.fn()}
        {...props}
      />
    </MemoryRouter>
  );

beforeEach(() => navigate.mockClear());

describe('OverviewSection', () => {
  it('shows the course, the counts, and the teacher actions', async () => {
    show();
    expect(screen.getByRole('heading', { name: 'DEMO-MATH8-IN-2026' })).toBeTruthy();
    expect(screen.getByText('Mathematics 8')).toBeTruthy();
    expect(screen.getByText('Instructor Radha Krishna')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    await screen.findByText('3');
    fireEvent.click(screen.getByRole('button', { name: 'Create Module' }));
    expect(navigate).toHaveBeenCalledWith('/courses/c1/modules');
    expect(screen.getByRole('button', { name: 'Configure Overview' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Customize Sidebar' })).toBeTruthy();
    expect(screen.getByText('Course join QR')).toBeTruthy();
  });

  it('tells the teacher when the course is not published', () => {
    show({ course: { ...course, published: false } });
    expect(screen.getByText('Not published. Students cannot open this course yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();
  });

  it('shows students the quiz and the announcements, and hides teacher controls', () => {
    show({ isInstructor: false });
    expect(screen.getByRole('button', { name: 'Join QuizWave' })).toBeTruthy();
    expect(screen.getByText('Latest announcements')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create Module' })).toBeNull();
    expect(screen.queryByText('Course join QR')).toBeNull();
  });

  it('opens the student list from the student count', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Students' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/courses/c1/students'));
  });
});
