import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { put: vi.fn() } }));

import axios from 'axios';
import { registrarGet, registrarPatch, downloadCsv } from '@/pages/registrar/registrarApi';
import { TakeAttendance } from '@/pages/TakeAttendance';
import { RegistrarAttendance } from '@/pages/registrar/RegistrarAttendance';
import { monthCsv } from '@/pages/registrar/attendanceApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;
const put = (axios as unknown as { put: ReturnType<typeof vi.fn> }).put;

const students = [
  { _id: 's1', firstName: 'Asha', rollNumber: '1', status: null, note: '', onLeave: false },
  { _id: 's2', firstName: 'Bilal', rollNumber: '2', status: null, note: '', onLeave: false },
  { _id: 's3', firstName: 'Chitra', rollNumber: '3', status: 'leave', note: 'Approved leave: Fever', onLeave: true },
];
const month = {
  class: { _id: 'c1', label: '7-A' },
  month: '2027-07',
  days: ['2027-07-01', '2027-07-02'],
  rows: [{ student: { _id: 's2', firstName: 'Bilal', rollNumber: '2', admissionNumber: 'A-2' }, marks: ['present', 'absent'], counts: {}, daysCounted: 2, percent: 50 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation(async (path: string) => {
    if (path.endsWith('/my-classes')) return { data: [{ _id: 'c1', label: '7-A', academicYear: '2027-28', isClassTeacher: true, markedToday: false }] };
    if (path.endsWith('/leave')) return { data: [{ _id: 'l1', studentId: 's2', fromDate: '2027-07-05', toDate: '2027-07-05', reason: 'Wedding', type: 'family', status: 'pending', student: { _id: 's2', firstName: 'Bilal' } }] };
    if (path.endsWith('/classes/c1')) return { data: { class: { _id: 'c1', label: '7-A', academicYear: '2027-28' }, date: '2027-07-05', period: -1, marked: false, markedAt: null, students } };
    if (path.endsWith('/today')) return { data: { date: '2027-07-05', classes: [{ classGroupId: 'c1', label: '7-A', marked: true, counts: { present: 2, absent: 1, late: 0, half_day: 0, leave: 0, excused: 0 }, percent: 66.7 }, { classGroupId: 'c2', label: '7-B', marked: false, counts: null, percent: null }], notMarked: ['7-B'], absentees: [{ _id: 's2', firstName: 'Bilal', classLevel: '7', section: 'A' }] } };
    if (path.endsWith('/low')) return { data: [{ studentId: 's2', daysCounted: 20, percent: 55, student: { _id: 's2', firstName: 'Bilal', classLevel: '7', section: 'A' } }] };
    if (path === '/api/sis/classes') return { data: [{ _id: 'c1', label: '7-A', academicYear: '2027-28', classLevel: '7', section: 'A' }] };
    if (path.endsWith('/month')) return { data: month };
    return { data: [] };
  });
});

describe('Class register (teacher)', () => {
  it('pre-fills approved leave, marks the rest present, and saves', async () => {
    put.mockResolvedValue({ data: { data: { saved: 3, notMarked: 0, counts: { present: 1, absent: 1, leave: 1 }, parentsAlerted: 1 } } });
    render(<TakeAttendance />);
    await screen.findByText('Asha');
    expect(within(screen.getByRole('group', { name: 'Status for Chitra' })).getByRole('button', { name: 'Leave' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(screen.getByRole('group', { name: 'Status for Bilal' })).getByRole('button', { name: 'Absent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark the rest present' }));
    expect(within(screen.getByRole('group', { name: 'Status for Asha' })).getByRole('button', { name: 'Present' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Save register' }));
    await screen.findByText(/1 parent told about the absence/);
    const body = put.mock.calls[0][1];
    expect(body.entries).toEqual(
      expect.arrayContaining([
        { studentId: 's1', status: 'present' },
        { studentId: 's2', status: 'absent' },
        { studentId: 's3', status: 'leave' },
      ])
    );
  });

  it('shows the server reason when saving is refused, and decides leave', async () => {
    put.mockRejectedValue({ response: { data: { message: 'Teachers can change attendance up to 7 days back' } } });
    patch.mockResolvedValue({ data: {} });
    render(<TakeAttendance />);
    await screen.findByText('Wedding', { exact: false });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/sis/attendance/leave/l1', { status: 'approved', note: undefined }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Status for Asha' })).getByRole('button', { name: 'Present' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save register' }));
    await screen.findByText('Teachers can change attendance up to 7 days back');
  });
});

describe('Office attendance', () => {
  const renderOffice = () => render(<MemoryRouter><RegistrarAttendance /></MemoryRouter>);

  it('shows today, the low list and the month register', async () => {
    renderOffice();
    await screen.findByText('Not taken yet: 7-B');
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText('Bilal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Below 75%' }));
    await screen.findByText('55%');

    fireEvent.click(screen.getByRole('tab', { name: 'Month register' }));
    // The month register is now a calendar; the CSV still has every day and student.
    expect(await screen.findByRole('grid', { name: 'Month attendance calendar' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    expect(downloadCsv).toHaveBeenCalledWith('attendance-7-A-2027-07.csv', expect.stringContaining('"Bilal"'));
  });

  it('writes the month CSV with day columns and the percentage', () => {
    const csv = monthCsv(month as never).split('\r\n');
    expect(csv[0]).toBe('"Roll","Admission no.","Name","01","02","Days counted","Attendance %"');
    expect(csv[1]).toBe('"2","A-2","Bilal","P","A","2","50"');
  });
});

describe('Period-wise register', () => {
  it('loads and saves the chosen period', async () => {
    put.mockResolvedValue({ data: { data: { saved: 1, notMarked: 2, counts: { present: 1, absent: 0 }, parentsAlerted: 0 } } });
    render(<TakeAttendance />);
    await screen.findByText('Asha');
    fireEvent.change(screen.getByLabelText('Register'), { target: { value: '2' } });
    await waitFor(() => expect(get).toHaveBeenCalledWith('/api/sis/attendance/classes/c1', expect.objectContaining({ period: 2 })));
    fireEvent.click(within(await screen.findByRole('group', { name: 'Status for Asha' })).getByRole('button', { name: 'Present' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save register' }));
    await waitFor(() => expect(put.mock.calls[0][1].period).toBe(2));
  });
});
