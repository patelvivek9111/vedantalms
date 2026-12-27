import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { timetableApi } from '@/pages/registrar/timetableApi';
import { MyTimetable } from '@/pages/MyTimetable';

let role = 'teacher';
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'u', role } }) }));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));

const slot = (day: number, periodIndex: number, subject: string, classLabel: string) => ({
  _id: `${day}-${periodIndex}`,
  classGroupId: 'g',
  classSubjectId: 's',
  day,
  periodIndex,
  subject,
  classLabel,
  teacherName: 'Ravi Shah',
});

const week = {
  schedule: {
    _id: 'b',
    name: 'School day',
    isDefault: true,
    days: [1, 2, 3, 4, 5, 6],
    periods: [
      { index: 0, start: '08:30', end: '09:10' },
      { index: 1, start: '09:10', end: '09:30', isBreak: true, label: 'Assembly' },
      { index: 2, start: '09:30', end: '10:10' },
      { index: 3, start: '10:10', end: '10:50' },
    ],
  },
  slots: [slot(3, 0, 'Science', '8-B'), slot(3, 2, 'Mathematics', '9-A'), slot(4, 0, 'History', '7-C')],
  cover: [{ ...slot(3, 3, 'English', '6-A'), reason: 'Sick leave' }],
};

beforeEach(() => {
  role = 'teacher';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 23, 8, 45)); // a Wednesday
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('MyTimetable', () => {
  it('shows the whole week, the class happening now and the next one', async () => {
    const mine = vi.spyOn(timetableApi, 'mine').mockResolvedValue({ data: week } as any);
    render(<MyTimetable />);

    const nowNext = within(await screen.findByRole('region', { name: 'Now and next' }));
    expect(nowNext.getByText('Science, 8-B')).toBeInTheDocument();
    expect(nowNext.getByText('Mathematics, 9-A')).toBeInTheDocument();
    expect(mine).toHaveBeenCalledWith('2026-12-23');

    const table = within(screen.getByRole('table'));
    expect(table.getByText('History')).toBeInTheDocument();
    expect(table.getByText('Assembly')).toBeInTheDocument();
    expect(table.getByText('Period 3')).toBeInTheDocument();
    expect(table.getByText('Cover: Sick leave')).toBeInTheDocument();
    expect(screen.getByText(/3 classes today/)).toBeInTheDocument();
  });

  it('switches day in the phone view', async () => {
    vi.spyOn(timetableApi, 'mine').mockResolvedValue({ data: week } as any);
    render(<MyTimetable />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thursday' }));
    const list = within(screen.getByRole('list'));
    expect(list.getByText('History')).toBeInTheDocument();
    expect(list.queryByText('Science')).not.toBeInTheDocument();
  });

  it('shows students their teacher', async () => {
    role = 'student';
    vi.spyOn(timetableApi, 'mine').mockResolvedValue({ data: { ...week, cover: [] } } as any);
    render(<MyTimetable />);
    expect(await screen.findByText('Science, Ravi Shah')).toBeInTheDocument();
  });

  it('offers another try when loading fails', async () => {
    vi.spyOn(timetableApi, 'mine').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ data: week } as any);
    render(<MyTimetable />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });
});
