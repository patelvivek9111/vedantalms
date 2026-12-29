import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
const auth = { user: { role: 'registrar' }, logout: vi.fn() };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { registrarGet, registrarPatch } from '@/pages/registrar/registrarApi';
import { RegistrarRecordDetail } from '@/pages/registrar/RegistrarRecordDetail';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;

const student = { _id: 's1', admissionNumber: 'ADM-4', firstName: 'Meera', lastName: 'Iyer', status: 'enrolled', classLevel: '1', section: 'A', rollNumber: '4', admissionDate: '2026-04-03', dateOfBirth: '2020-01-01', ids: {}, medical: { allergies: 'Peanuts' } };
const link = { _id: 'l1', guardianId: 'g1', relationship: 'mother', isPrimary: true };
const guardian = { _id: 'g1', firstName: 'Parent', lastName: 'Iyer', phone: '+91 90000 00013', userId: 'u9' };
const detail = (over = {}, s = {}) => ({ student: { ...student, ...s }, login: null, guardians: [{ link, guardian }], consents: [], currentConsent: {}, ...over });
const counts = { present: 20, absent: 2, late: 1, half_day: 0, leave: 1, excused: 0 };
const now = new Date();
const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const bill = { _id: 'b1', label: 'Term 2', dueDate: '2026-10-10', lines: [], total: 1500000, paid: 0, waived: 0, balance: 1500000, lateFeeDue: 0, overdue: true, status: 'open' };
const ledger = {
  student: { _id: 's1', firstName: 'Meera' },
  summary: { billed: 3000000, paid: 0, balance: 3000000, overdue: 1500000, lateFeeDue: 0 },
  bills: [bill, { ...bill, _id: 'b2', label: 'Term 3', dueDate: '2099-01-10', overdue: false }],
  payments: [], concessions: [], entries: [], hold: { onHold: false },
};
const card = { school: 'S', format: 'cbse', academicYear: '2026-27', student, terms: [], exams: [], rows: [], overall: { percent: null, grade: '', result: null }, attendance: { percent: null }, assessments: [], areas: [], domains: [], scale: [], promotion: null };
let record: unknown;

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.role = 'registrar';
  record = detail();
  get.mockImplementation(async (path: string) => {
    if (path === '/api/sis/students/s1') return { data: record };
    if (path.endsWith('/ledger')) return { data: ledger };
    if (path.startsWith('/api/sis/attendance/students/')) return { data: { counts, daysCounted: 24, percent: 87.5, months: [{ month, counts, daysCounted: 24, percent: 87.5 }], recentAbsences: [{ date: '2026-12-02', status: 'absent' }] } };
    if (path.endsWith('/report-card')) return { data: card };
    if (path.endsWith('/documents')) return { data: { types: [], documents: [{ _id: 'd1', type: 'Address proof', status: 'pending' }] } };
    if (path === '/api/registrar/students/u1') return { data: { liveGrades: [{ courseId: 'c1', title: 'Mathematics', teacherName: 'Kavita Rao' }], grades: [] } };
    if (path.includes('/classes')) return { data: [{ _id: 'k1', classLevel: '1', section: 'A' }, { _id: 'k2', classLevel: '1', section: 'B' }] };
    return { data: [] };
  });
});

const show = (q = '') =>
  render(
    <MemoryRouter initialEntries={[`/registrar/records/s1${q}`]}>
      <Routes>
        <Route path="/registrar/records/:recordId" element={<RegistrarRecordDetail />} />
      </Routes>
    </MemoryRouter>
  );

describe('Student page', () => {
  it('opens on fees, attendance, family and what is missing', async () => {
    show();
    expect(await screen.findByText('₹15,000.00 overdue')).toBeTruthy();
    expect(screen.getByText(/Next: ₹15,000.00 due 10 Jan 2099/)).toBeTruthy();
    expect(await screen.findByText('87.5%')).toBeTruthy();
    expect(screen.getByText('Absent 2 days this month')).toBeTruthy();
    expect(screen.getByRole('link', { name: '+91 90000 00013' }).getAttribute('href')).toBe('tel:+919000000013');
    expect(screen.getByRole('note').textContent).toContain('Peanuts');
    const missing = within(screen.getByRole('region', { name: 'Still missing' }));
    await missing.findByRole('button', { name: 'Address proof' });
    expect(missing.getAllByRole('button').map((b) => b.textContent)).toEqual(['Student login', 'APAAR ID', 'Birth certificate', 'Address proof']);
    fireEvent.click(missing.getByRole('button', { name: 'Student login' }));
    expect(screen.getByRole('tab', { name: 'Details' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Give student login' })).toBeTruthy();
  });

  it('shows a college student by semester, with university results', async () => {
    record = detail({}, { classLevel: '', section: '', programId: 'p1', college: { semester: 2 } });
    const school = get.getMockImplementation()!;
    get.mockImplementation(async (path: string) =>
      path.endsWith('/college/students/s1/results') ? { data: { semesters: [{ semester: 1, sgpa: 7, credits: 8, rows: [] }], cgpa: 7.2, creditsEarned: 8, backlogs: ['PHY102'] } } : school(path)
    );
    show();
    expect(await screen.findByText('CGPA 7.2')).toBeInTheDocument();
    expect(screen.getByText(/8 credits earned · Still to pass PHY102/)).toBeInTheDocument();
    expect(screen.queryByText('Not in a class yet')).not.toBeInTheDocument();
    expect(screen.queryByText('Class and section')).not.toBeInTheDocument();
  });

  it('lets Office staff see bills but only an admin take a payment', async () => {
    const first = show('?tab=fees');
    expect(await screen.findByText('Term 2')).toBeTruthy();
    expect(screen.getByText(/View only/)).toBeTruthy();
    expect(screen.queryByText('Take a payment')).toBeNull();
    expect(screen.queryByLabelText('Find student')).toBeNull();
    first.unmount();
    auth.user.role = 'admin';
    show('?tab=fees');
    expect(await screen.findByText('Take a payment')).toBeTruthy();
  });

  it('shows attendance by month, and course marks once there is a login', async () => {
    record = detail({ login: { _id: 'u1', email: 'm@x.com' } });
    show('?tab=attendance');
    const table = await screen.findByRole('table', { name: 'Attendance by month' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(screen.getByText('2 Dec 2026 · Absent')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Results' }));
    expect(await screen.findByText('Mathematics')).toBeTruthy();
    expect(screen.getByText('No exam marks entered yet.')).toBeTruthy();
  });

  it('keeps unsaved details when the class is changed, without putting the old class back', async () => {
    show('?tab=details');
    fireEvent.change(await screen.findByLabelText('House'), { target: { value: 'Blue' } });
    expect(screen.getByRole('tab', { name: /Details.*not saved yet/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change class' }));
    const form = within(screen.getByRole('form', { name: 'Change class' }));
    await form.findByRole('option', { name: '1-B' });
    fireEvent.change(form.getByLabelText('New class'), { target: { value: '1|B' } });
    fireEvent.change(form.getByLabelText('New roll number'), { target: { value: '9' } });
    patch.mockImplementation(async () => {
      record = detail({}, { section: 'B', rollNumber: '9' });
      return { data: {} };
    });
    fireEvent.click(form.getByRole('button', { name: 'Save class' }));
    expect(await screen.findByText('Meera is now in class 1-B')).toBeTruthy();
    expect(patch).toHaveBeenCalledWith('/api/sis/students/s1', { classLevel: '1', section: 'B', rollNumber: '9' });
    expect((screen.getByLabelText('House') as HTMLInputElement).value).toBe('Blue');
    fireEvent.click(screen.getByRole('button', { name: 'Save student record' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    expect(patch.mock.calls[1][1]).toMatchObject({ house: 'Blue', section: 'B', rollNumber: '9' });
  });

  it('shows a student who has left as finished, with nothing to chase', async () => {
    record = detail({}, { status: 'alumni', classLevel: '12', leftDate: '2026-03-31' });
    show();
    expect(await screen.findByText('Passed out Mar 2026')).toBeTruthy();
    expect(screen.queryByText('Still missing')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change class' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Leaving certificates' })).toBeTruthy();
  });
});
