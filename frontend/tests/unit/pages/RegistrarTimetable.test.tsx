import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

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
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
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
    render(<RegistrarTimetable />);
    expect(await screen.findByText('Class 6-A')).toBeTruthy();
    expect(screen.getByText(/30 students/)).toBeTruthy();
  });

  it('shows the grid with breaks, sets a period and builds all classes', async () => {
    post.mockResolvedValue({ data: { classes: 1, placed: 9, unplaced: [{ classLabel: '6-A', subject: 'Maths', periodsNotPlaced: 1 }] } });
    render(<RegistrarTimetable />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Timetable' }));
    const grid = await screen.findByRole('table', { name: 'Weekly timetable' });
    expect(within(grid).getAllByText('Break')).toHaveLength(3);
    expect((within(grid).getByLabelText('Mon period 1') as HTMLSelectElement).value).toBe('s1');

    fireEvent.change(within(grid).getByLabelText('Tue period 1'), { target: { value: 's1' } });
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/sis/classes/c1/timetable', { day: 2, periodIndex: 0, classSubjectId: 's1' }, expect.anything()));

    fireEvent.click(screen.getByRole('button', { name: 'Build all classes' }));
    expect(await screen.findByText(/Placed 9 periods across 1 classes. Could not fit: 6-A Maths \(1\)/)).toBeTruthy();
  });
});
