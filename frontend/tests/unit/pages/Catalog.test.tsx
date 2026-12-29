import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const { get, post, auth } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), auth: { user: { _id: 'u1', role: 'student' } } }));
vi.mock('@/services/api', () => ({ default: { get, post } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/useBottomNavSwipe', () => ({ useBottomNavSwipe: () => ({ enabled: false }) }));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));

import Catalog from '@/pages/Catalog';
import CatalogCoursePage from '@/pages/CatalogCoursePage';

const course = (id: string, title: string, catalog = {}, rest = {}) => ({
  _id: id,
  title,
  published: true,
  instructor: { _id: 't1', firstName: 'Mira', lastName: 'Shah' },
  catalog: { subject: 'Science', startDate: '2026-06-01T00:00:00Z', endDate: '2027-03-31T00:00:00Z', ...catalog },
  studentCount: 2,
  ...rest,
});
let options: object = { mode: 'mixed' };
const respond = (...data: object[]) =>
  get.mockImplementation(async (path: string) => ({ data: path === '/catalog/options' ? { data: options } : { success: true, data } }));
const Address = () => <output data-testid="address">{useLocation().pathname + useLocation().search}</output>;
const show = (at = '/catalog') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <Address />
      <Routes>
        <Route path="/catalog" element={<Catalog />} />
        <Route path="/catalog/:courseId" element={<CatalogCoursePage />} />
      </Routes>
    </MemoryRouter>
  );
const address = () => screen.getByTestId('address').textContent;
const joining = async () => within(await screen.findByRole('complementary', { name: 'Joining' }));

beforeEach(() => {
  vi.clearAllMocks();
  options = { mode: 'mixed' };
  auth.user = { _id: 'u1', role: 'student' };
  post.mockResolvedValue({ data: { success: true } });
});

describe('Catalog', () => {
  it('shows courses straight away, the ones to join first', async () => {
    respond(
      course('1', 'Algebra', {}, { joinBlock: { state: 'term_enrollment_closed', message: 'Closed' } }),
      course('2', 'Biology', {}, { isEnrolled: true }),
      course('3', 'Chemistry')
    );
    show();
    const groups = (await screen.findAllByRole('list')).map((list) => [list.getAttribute('aria-labelledby'), within(list).getByRole('link').textContent]);
    expect(groups.map(([id]) => id)).toEqual(['catalog-open', 'catalog-mine', 'catalog-closed']);
    expect(groups[0][1]).toContain('Open to join');
    expect(groups[1][1]).toContain('Enrolled');
    expect(groups[2][1]).toContain('Enrollment closed');
    expect(screen.getByText('3 courses, 1 open to you')).toBeTruthy();
  });

  it('keeps the search and filters in the address, and going to a course and back', async () => {
    respond(course('1', 'Biology', { courseCode: 'BIO1' }), course('2', 'Algebra', { subject: 'Mathematics' }));
    show('/catalog?subject=Mathematics');
    expect(await screen.findByRole('link', { name: /Algebra/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Biology/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Search courses/), { target: { value: 'biology' } });
    expect(address()).toBe('/catalog?subject=Mathematics&q=biology');
    expect(screen.getByText('No courses found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(address()).toBe('/catalog');
    fireEvent.change(screen.getByLabelText(/Search courses/), { target: { value: 'bio1' } });
    fireEvent.click(screen.getByRole('link', { name: /Biology/ }));
    expect(address()).toBe('/catalog/1?q=bio1');
    expect((await screen.findByRole('link', { name: 'Course catalog' })).getAttribute('href')).toBe('/catalog?q=bio1');
  });

  it('offers only filters that narrow the list, and uses school words for a school', async () => {
    options = { mode: 'school' };
    respond(
      course('1', 'Biology', { levels: ['8'], creditHours: 3 }),
      course('2', 'Algebra', { levels: ['10'], creditHours: 4 }),
      course('3', 'Chess club')
    );
    show();
    fireEvent.change(await screen.findByLabelText('Class'), { target: { value: '8' } });
    expect(screen.queryByLabelText('Subject')).toBeNull();
    expect(screen.queryByLabelText('Credits')).toBeNull();
    expect(screen.queryByText(/credit/)).toBeNull();
    // A course for no class in particular is open to class 8 too.
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/catalog/1?level=8', '/catalog/3?level=8']);
  });

  it('gives a college terms, departments, course types and credits to filter by', async () => {
    options = { mode: 'college' };
    respond(
      course('1', 'Biology', { creditHours: 3 }, { term: 'Fall', department: 'Science', courseType: 'major' }),
      course('2', 'Algebra', { creditHours: 4 }, { term: 'Spring', department: 'Arts', courseType: 'minor' })
    );
    show();
    fireEvent.change(await screen.findByLabelText('Course type'), { target: { value: 'major' } });
    for (const label of ['Term', 'Department', 'Credits']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('can show only courses the student can join', async () => {
    respond(course('1', 'Biology', {}, { isEnrolled: true }), course('2', 'Algebra'));
    show();
    fireEvent.click(await screen.findByLabelText('Only courses I can join'));
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(address()).toBe('/catalog?open=1');
  });

  it('tells an instructor they teach a course, even with an old join request, and shows when it is over its limit', async () => {
    auth.user = { _id: 't1', role: 'teacher' };
    respond(course('1', 'Biology', { maxStudents: 1 }, { hasEnrollmentRequest: true }));
    show();
    expect(await screen.findByText('You teach this')).toBeTruthy();
    expect(screen.getByText('2 students, limit 1')).toBeTruthy();
  });

  it('says why a student cannot join, and offers no button', async () => {
    respond(course('1', 'Biology 2', {}, { joinBlock: { state: 'prerequisites_not_met', message: 'Take BIO101 first' } }));
    show();
    expect(await screen.findByText('Take BIO101 first')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: /Biology 2/ }));
    const panel = await joining();
    expect(panel.getByText('Take BIO101 first')).toBeTruthy();
    expect(panel.queryByRole('button')).toBeNull();
  });

  it('lets a student leave the waitlist', async () => {
    respond(course('1', 'Biology', { maxStudents: 2 }, { isOnWaitlist: true, waitlistPosition: 2 }));
    show('/catalog/1');
    fireEvent.click(await screen.findByRole('button', { name: 'Leave waitlist' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/courses/1/leave-waitlist', {}));
  });

  it('enrolls, then lets the student leave after confirming', async () => {
    respond(course('1', 'Biology'));
    show('/catalog/1');
    const enroll = await screen.findByRole('button', { name: 'Enroll' });
    respond(course('1', 'Biology', {}, { isEnrolled: true }));
    fireEvent.click(enroll);
    await screen.findByText('Enrolled');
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
    show('/catalog/1');
    expect((await joining()).queryAllByRole('button').map((button) => button.textContent)).toEqual(label ? [label] : []);
  });

  it('says so when a link points to a course the person cannot see', async () => {
    respond(course('1', 'Biology'));
    show('/catalog/other');
    expect(await screen.findByText("This course isn't in your catalog")).toBeTruthy();
  });

  it('offers another try when loading fails', async () => {
    get.mockRejectedValue(new Error('offline'));
    show();
    expect(await screen.findByRole('alert')).toBeTruthy();
    respond(course('1', 'Biology'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /Biology/ })).toBeTruthy();
  });
});
