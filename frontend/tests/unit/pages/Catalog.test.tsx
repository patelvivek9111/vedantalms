import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { get, post, auth } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), auth: { user: { _id: 'u1', role: 'student' } } }));
vi.mock('@/services/api', () => ({ default: { get, post } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/useBottomNavSwipe', () => ({ useBottomNavSwipe: () => ({ enabled: false }) }));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));

import Catalog from '@/pages/Catalog';

const course = (id: string, title: string, catalog = {}, rest = {}) => ({
  _id: id,
  title,
  published: true,
  instructor: { _id: 't1', firstName: 'Mira', lastName: 'Shah' },
  catalog: { subject: 'Science', startDate: '2026-06-01T00:00:00Z', endDate: '2027-03-31T00:00:00Z', ...catalog },
  studentCount: 2,
  ...rest,
});
const respond = (...data: object[]) => get.mockResolvedValue({ data: { success: true, data } });
const show = () => render(<MemoryRouter><Catalog /></MemoryRouter>);
const card = async (name: string) => {
  fireEvent.change(await screen.findByLabelText('Subject'), { target: { value: 'Science' } });
  return screen.findByRole('button', { name });
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = { _id: 'u1', role: 'student' };
  post.mockResolvedValue({ data: { success: true } });
});

describe('Catalog', () => {
  it('lists courses only after a search or a subject is chosen', async () => {
    respond(course('1', 'Biology', { courseCode: 'BIO1' }), course('2', 'Algebra', { subject: 'Mathematics' }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: /^Mathematics/ }));
    expect(screen.getByRole('button', { name: 'Algebra' })).toBeTruthy();
    expect(screen.getByText('1 course found')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'BIO1' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search courses'), { target: { value: 'biology' } });
    expect(screen.getByText('No courses found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.queryByRole('list', { name: 'Courses' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'BIO1' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search courses'), { target: { value: 'bio' } });
    expect(screen.getByRole('button', { name: 'BIO1' })).toBeTruthy();
  });

  it('tells an instructor they teach a course, even with an old join request, and shows when it is over its limit', async () => {
    auth.user = { _id: 't1', role: 'teacher' };
    respond(course('1', 'Biology', { maxStudents: 1 }, { hasEnrollmentRequest: true }));
    show();
    await card('Biology');
    expect(screen.getByText('You teach this')).toBeTruthy();
    expect(screen.getByText('2 students, limit 1')).toBeTruthy();
  });

  it('says why a student cannot join, and offers no button', async () => {
    respond(course('1', 'Biology 2', {}, { joinBlock: { state: 'prerequisites_not_met', message: 'Take BIO101 first' } }));
    show();
    fireEvent.click(await card('Biology 2'));
    expect(screen.getByText('Prerequisites needed')).toBeTruthy();
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Take BIO101 first.')).toBeTruthy();
    expect(dialog.queryByRole('button', { name: 'Enroll' })).toBeNull();
  });

  it('lets a student leave the waitlist', async () => {
    respond(course('1', 'Biology', { maxStudents: 2 }, { isOnWaitlist: true, waitlistPosition: 2 }));
    show();
    fireEvent.click(await card('Biology'));
    fireEvent.click(await screen.findByRole('button', { name: 'Leave waitlist' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/courses/1/leave-waitlist', {}));
  });

  it('enrolls, then lets the student leave after confirming', async () => {
    respond(course('1', 'Biology'));
    show();
    fireEvent.click(await card('Biology'));
    respond(course('1', 'Biology', {}, { isEnrolled: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Enroll' }));
    await screen.findByText("You're enrolled in this course.");
    expect(post).toHaveBeenCalledWith('/courses/1/enroll', {});
    expect(screen.getByRole('link', { name: 'Open course' }).getAttribute('href')).toBe('/courses/1');

    await waitFor(() => fireEvent.click(screen.getByRole('button', { name: 'Leave course' })));
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, leave' }));
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/courses/1/unenroll-self', {}));
  });

  it.each([
    ['a full course', { maxStudents: 2 }, {}, 'student', 'Join waitlist'],
    ['a full course that takes teachers', { maxStudents: 2, allowTeacherEnrollment: true }, {}, 'teacher', 'Enroll anyway'],
    ['a course where the teacher approves', {}, { needsApproval: true }, 'student', 'Ask to join'],
    ['a course that takes no teachers', {}, {}, 'teacher', null],
    ['a course past its deadline', { enrollmentDeadline: '2020-01-01T00:00:00Z' }, {}, 'student', null],
    ['a request still waiting', {}, { hasEnrollmentRequest: true }, 'student', null],
  ])('offers the right button for %s', async (_case, catalog, rest, role, label) => {
    auth.user = { _id: 'u1', role };
    respond(course('1', 'Biology', catalog, rest));
    show();
    fireEvent.click(await card('Biology'));
    const buttons = within(await screen.findByRole('dialog')).getAllByRole('button').map((button) => button.textContent).filter(Boolean);
    expect(buttons).toEqual(label ? [label] : []);
  });

  it('offers another try when loading fails', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    show();
    expect(await screen.findByRole('alert')).toBeTruthy();
    respond(course('1', 'Biology'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await card('Biology');
  });
});
