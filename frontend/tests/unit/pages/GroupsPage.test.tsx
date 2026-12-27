import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { get, auth } = vi.hoisted(() => ({ get: vi.fn(), auth: { role: 'teacher' } }));
vi.mock('@/services/api', () => ({ default: { get } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'u1', role: auth.role }, loading: false }) }));
vi.mock('@/contexts/CourseContext', () => ({ useCourse: () => ({ courses: [{ _id: 'c1', defaultColor: '#556B2F' }] }) }));
vi.mock('@/hooks/useUserPreferencesQuery', () => ({ useUserPreferencesQuery: () => ({ data: {} }) }));
vi.mock('@/hooks/useBottomNavSwipe', () => ({ useBottomNavSwipe: () => ({ enabled: false }) }));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));

import Groups from '@/pages/Groups';

const maths = { _id: 'c1', title: 'Math101' };
const science = { _id: 'c2', title: 'Science' };
const sets = [
  { _id: 's1', name: 'Alpha', course: maths, allowSelfSignup: true, totalGroups: 1, totalMembers: 4 },
  { _id: 's2', name: 'Lab partners', course: science, allowSelfSignup: false, totalGroups: 3, totalMembers: 6 },
];
const show = () => render(<MemoryRouter><Groups /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'teacher';
  get.mockResolvedValue({ data: { data: sets, stats: { totalGroups: 4, totalMembers: 8 } } });
});

describe('Groups', () => {
  it('shows a teacher each group set with its size, and filters by name and course', async () => {
    show();
    expect((await screen.findByRole('link', { name: 'Alpha' })).getAttribute('href')).toBe('/groupsets/s1');
    expect(get).toHaveBeenCalledWith('/groups/sets/my');
    expect(screen.getByText('2 group sets, 4 groups and 8 students across your courses')).toBeTruthy();
    expect(screen.getByText('1 group, 4 students')).toBeTruthy();
    expect(screen.getAllByText('Students can join themselves')).toHaveLength(1);

    fireEvent.change(screen.getByLabelText('Course'), { target: { value: 'c2' } });
    expect(screen.queryByRole('link', { name: 'Alpha' })).toBeNull();
    expect(screen.getByText('1 of 2 group sets')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search group sets'), { target: { value: 'alpha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('shows a student the groups they are in', async () => {
    auth.role = 'student';
    const team = { _id: 'g1', name: 'Team 1', course: maths, members: [{ firstName: 'Asha' }], leader: { firstName: 'Asha', lastName: 'Rao' } };
    get.mockResolvedValue({ data: { data: [team] } });
    show();
    expect((await screen.findByRole('link', { name: 'Team 1' })).getAttribute('href')).toBe('/groups/g1');
    expect(get).toHaveBeenCalledWith('/groups/my');
    expect(screen.getByText('1 member')).toBeTruthy();
    expect(screen.getByText('Leader: Asha Rao')).toBeTruthy();
  });

  it('offers another try when loading fails, and sends a teacher with no group sets to their courses', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    show();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('No group sets yet')).toBeNull();
    get.mockResolvedValue({ data: { data: [] } });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect((await screen.findByRole('link', { name: 'Go to my courses' })).getAttribute('href')).toBe('/dashboard');
  });
});
