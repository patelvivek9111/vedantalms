import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
}));
vi.mock('axios', () => ({ default: { put: vi.fn().mockResolvedValue({ data: {} }), delete: vi.fn().mockResolvedValue({ data: {} }) } }));

import axios from 'axios';
import { registrarGet, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarTimetable } from '@/pages/registrar/RegistrarTimetable';
import { currentAcademicYear } from '@/pages/registrar/timetableApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const put = (axios as unknown as { put: ReturnType<typeof vi.fn> }).put;

const cls = { _id: 'c1', academicYear: '2027-28', classLevel: '6', section: 'A', label: '6-A', studentCount: 30 };
const schedule = { _id: 'b1', name: 'Day', isDefault: true, days: [1, 2], periods: [{ index: 0, label: '1', start: '08:00', end: '08:40' }, { index: 1, label: 'Break', start: '08:40', end: '09:00', isBreak: true }] };
const subjects = [{ _id: 's1', subject: 'Maths', teacherId: 't1', teacherName: 'Ms Iyer', periodsPerWeek: 5, maxPerDay: 2, placed: 1 }];

describe('Office timetable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/classes') return { data: [cls] };
      if (path === '/api/sis/teachers') return { data: [{ _id: 't1', name: 'Ms Iyer' }] };
      if (path.endsWith('/subjects')) return { data: subjects };
      if (path.endsWith('/timetable')) return { data: { class: cls, schedule, slots: [{ _id: 'x', day: 1, periodIndex: 0, classSubjectId: 's1', subject: 'Maths', teacherName: 'Ms Iyer', classLabel: '6-A' }] } };
      if (path === '/api/sis/bell-schedules') return { data: [schedule] };
      return { data: [] };
    });
  });

  it('uses the Indian school year and lists classes with student counts', async () => {
    expect(currentAcademicYear(new Date('2027-05-10'))).toBe('2027-28');
    expect(currentAcademicYear(new Date('2028-02-10'))).toBe('2027-28');
    render(<RegistrarTimetable />, { wrapper: MemoryRouter });
    expect(await screen.findByText('Class 6-A')).toBeTruthy();
    expect(screen.getByText(/30 students/)).toBeTruthy();
  });

  it('says who in the class is missing from its courses, and enrolls them', async () => {
    let missing = 2;
    const base = get.getMockImplementation()!;
    get.mockImplementation(async (path: string) => (path.endsWith('/course-enrollment') ? { data: { courses: 3, students: 30, noLogin: 1, missing } } : base(path)));
    (registrarPost as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      missing = 0;
      return { data: {} };
    });
    render(<RegistrarTimetable />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));
    expect(await screen.findByText(/2 students are missing from this class’s courses. 1 student has no login yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Enroll them' }));
    expect(await screen.findByText(/Everyone with a login in this class is in its courses/)).toBeTruthy();
    expect(registrarPost).toHaveBeenCalledWith('/api/sis/classes/c1/course-enrollment', {});
  });

  it('shows the grid with breaks and saves a period when asked', async () => {
    render(<RegistrarTimetable />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole('tab', { name: 'Timetable' }));
    const grid = await screen.findByRole('table', { name: 'Weekly timetable' });
    // One break cell per school day.
    expect(within(grid).getAllByText('Break')).toHaveLength(2);
    expect((within(grid).getByLabelText('Mon period 1') as HTMLSelectElement).value).toBe('s1');

    fireEvent.change(within(grid).getByLabelText('Tue period 1'), { target: { value: 's1' } });
    // Changes are kept as a draft until the Office presses Save timetable.
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save timetable' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/sis/classes/c1/timetable', { day: 2, periodIndex: 0, classSubjectId: 's1' }, expect.anything()));

  });
});
