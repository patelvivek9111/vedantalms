import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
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

import { registrarGet, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarYearEnd } from '@/pages/registrar/RegistrarYearEnd';
import { StudentLeaving } from '@/pages/registrar/StudentLeaving';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;

const nextClasses = [
  { _id: 'n6', label: '6-B', classLevel: '6', section: 'B' },
  { _id: 'n7', label: '7-B', classLevel: '7', section: 'B' },
];
const overview = (over = {}) => ({
  year: '2026-27', nextYear: '2027-28', years: ['2025-26', '2026-27'], waiting: 3, noClass: [], nextClasses,
  classes: [
    { _id: 'c6', label: '6-B', classLevel: '6', waiting: 2, decided: 0, passesOut: false },
    { _id: 'c12', label: '12-A', classLevel: '12', waiting: 1, decided: 0, passesOut: true },
  ],
  plans: [{ _id: 'p1', name: 'Tuition', status: 'published', classLevels: ['7'], students: 2, waiting: 2 }],
  ...over,
});
const detail6 = {
  class: { _id: 'c6', label: '6-B', classLevel: '6', academicYear: '2026-27' }, nextLevel: '7', suggested: 'n7', decided: [],
  waiting: [{ _id: 's1', firstName: 'Aarav', admissionNumber: 'A1' }, { _id: 's2', firstName: 'Ishaan', admissionNumber: 'A2' }],
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.role = 'registrar';
});

describe('Year end', () => {
  const show = () => render(<MemoryRouter><RegistrarYearEnd /></MemoryRouter>);

  it('starts by setting up next year’s classes', async () => {
    get.mockResolvedValue({ data: overview({ nextClasses: [] }) });
    post.mockResolvedValue({ data: { created: 2, year: '2027-28' } });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Set up classes for 2027-28' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/year-end/classes', { year: '2026-27' }));
    expect(await screen.findByText('2 classes set up for 2027-28.')).toBeTruthy();
    expect(screen.queryByText('Decide each class')).toBeNull();
  });

  it('moves everyone up unless changed, and holds the bills until every class is done', async () => {
    get.mockImplementation(async (path: string) => ({ data: path.includes('/classes/') ? detail6 : overview() }));
    post.mockResolvedValue({ data: { moved: 2 } });
    show();
    const ishaan = (await screen.findByLabelText('Next year for Ishaan')) as HTMLSelectElement;
    expect(ishaan.value).toBe('n7');
    expect(screen.getByText(/2 classes are left/)).toBeTruthy();
    expect(screen.getByText('Waiting')).toBeTruthy();
    fireEvent.change(ishaan, { target: { value: 'n6' } });
    expect(screen.getByText(/1 move to a new class, 1 stay back/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm class 6-B' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/sis/year-end/classes/c6', { moves: [{ studentId: 's1', to: 'n7' }, { studentId: 's2', to: 'n6' }] })
    );
  });

  it('lets only an admin make the bills', async () => {
    const classes = overview().classes.map((c) => ({ ...c, decided: c.waiting, waiting: 0 }));
    get.mockResolvedValue({ data: overview({ classes, waiting: 0 }) });
    const { unmount } = show();
    expect(await screen.findByText('2 students not billed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Make bills/ })).toBeNull();
    unmount();
    auth.user.role = 'admin';
    post.mockResolvedValue({ data: { students: 2, bills: 4 } });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Make bills for 2 students' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/fees/structures/p1/apply'));
  });
});

describe('A student leaving', () => {
  const summary = (over = {}) => ({
    student: { _id: 's1', firstName: 'Kabir', lastName: 'Das', admissionNumber: 'K1', classLevel: '12', section: 'B', status: 'enrolled' },
    due: 1500000, booksOut: 0, tc: null, character: null, suggested: 'alumni', ...over,
  });
  const show = () =>
    render(
      <MemoryRouter initialEntries={['/registrar/records/s1/leaving']}>
        <Routes><Route path="/registrar/records/:recordId/leaving" element={<StudentLeaving />} /></Routes>
      </MemoryRouter>
    );

  it('waits for the fees and tells the accountant', async () => {
    get.mockResolvedValue({ data: summary() });
    post.mockResolvedValue({ data: { told: 1 } });
    show();
    expect(await screen.findByText('Fees: ₹15,000.00 still due')).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Passed out/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('button', { name: 'Issue and close record' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tell the accountant' }));
    expect(await screen.findByText(/The accountant has been told/)).toBeTruthy();
  });

  it('lets an admin allow it with a reason, and issues everything together', async () => {
    auth.user.role = 'admin';
    get.mockResolvedValueOnce({ data: summary() });
    get.mockResolvedValue({ data: summary({ tc: { _id: 'c1', number: 'TC/2627/0001' }, student: { ...summary().student, status: 'alumni' } }) });
    post.mockResolvedValue({ data: { tc: { number: 'TC/2627/0001' }, character: null } });
    show();
    fireEvent.change(await screen.findByLabelText('Reason to let them leave with fees due'), { target: { value: 'Paying later' } });
    fireEvent.click(screen.getByRole('button', { name: 'Issue and close record' }));
    expect(await screen.findByText(/Transfer certificate TC\/2627\/0001 is ready to print/)).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/api/sis/students/s1/leaving', expect.objectContaining({ kind: 'alumni', overrideReason: 'Paying later', reason: 'Completed studies at this school', character: false }));
    expect(screen.getByText('Kabir has passed out')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Issue and close record' })).toBeNull();
  });
});
