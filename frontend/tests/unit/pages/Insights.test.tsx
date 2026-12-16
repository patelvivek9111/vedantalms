import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin' }, logout: vi.fn() }) }));

import axios from 'axios';
import { downloadCsv, registrarGet, registrarPost } from '@/pages/registrar/registrarApi';
import { OverviewPanel, ReportBuilder } from '@/pages/insights/Insights';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const ax = axios as unknown as { post: ReturnType<typeof vi.fn> };

const overview = {
  asOf: '2026-12-15',
  sections: { money: true, school: true },
  money: { collectedToday: 500000, receiptsToday: 1, collectedMonth: 500000, collectedYear: 900000, byMode: { upi: 500000 }, months: [{ month: '2026-12', amount: 500000 }], outstanding: 2000000, overdue: 1000000, overdueStudents: 1 },
  students: { enrolled: 3, joinedThisYear: 1, leftThisYear: 1, byClass: [{ classLevel: '9', count: 2 }], byGender: { female: 2, male: 1 } },
  attendance: { today: { percent: 50, present: 1, absent: 1, classesMarked: 1, classesTotal: 2, notMarked: ['10-A'] }, trend: [{ date: '2026-12-15', percent: 50 }] },
  admissions: { stages: { applied: 4 }, total: 4 },
  welfare: { openConcerns: 1, seriousOpen: 1, meritsMonth: 0, sickRoomToday: 0 },
  campus: { busRoutes: 1, busSeats: 40, busRiders: 12, hostelBeds: 10, hostelOccupied: 6, overdueBooks: 2, pendingPurchaseRequests: 1, certificatesMonth: 3 },
};
const fields = { columns: [{ key: 'admissionNumber', label: 'Admission no.' }, { key: 'name', label: 'Name' }, { key: 'classLevel', label: 'Class' }, { key: 'feeOverdue', label: 'Fee overdue (₹)', money: true }], filters: ['classLevel', 'feeOverdueOnly'] };

beforeEach(() => vi.clearAllMocks());

describe('Office home overview', () => {
  it('shows today across the school', async () => {
    get.mockResolvedValue({ data: overview });
    render(<OverviewPanel />);
    expect(await screen.findByText('50%')).toBeTruthy();
    expect(document.body.textContent).toContain('Not yet: 10-A');
    expect(document.body.textContent).toContain('₹10,000');
    expect(document.body.textContent).toContain('Applied: 4');
    expect(document.body.textContent).toContain('6 of 10 beds');
  });

  it('shows only money when the school sections are not allowed', async () => {
    get.mockResolvedValue({ data: { asOf: '2026-12-15', sections: { money: true, school: false }, money: overview.money } });
    render(<OverviewPanel />);
    expect(await screen.findByText('Fees collected today')).toBeTruthy();
    expect(screen.queryByText('Attendance today')).toBeNull();
  });

  it('leaves out campus lines for sections the school has switched off', async () => {
    get.mockResolvedValue({ data: overview });
    render(<OverviewPanel modules={['library']} />);
    expect(await screen.findByText('50%')).toBeTruthy();
    expect(document.body.textContent).not.toContain('beds');
    expect(document.body.textContent).not.toContain('riders');
    expect(document.body.textContent).toContain('Library books overdue');
    expect(document.body.textContent).toContain('Certificates this month');
  });
});

describe('Report builder', () => {
  const routeGet = () =>
    get.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/report-fields') ? fields : [] }));

  it('runs a report with filters and sort, then downloads it', async () => {
    routeGet();
    post.mockResolvedValue({ data: { columns: [{ key: 'name', label: 'Name' }, { key: 'feeOverdue', label: 'Fee overdue (₹)' }], rows: [{ name: 'Asha Rao', feeOverdue: 10000 }], count: 1, truncated: false, days: 90 } });
    ax.post.mockResolvedValue({ data: 'Name\r\nAsha Rao\r\n' });
    render(<ReportBuilder />);
    fireEvent.click(await screen.findByLabelText('Fee overdue (₹)'));
    fireEvent.click(screen.getByLabelText('Admission no.'));
    fireEvent.change(screen.getByLabelText('Class is'), { target: { value: '9' } });
    fireEvent.click(screen.getByLabelText('Only students with overdue fees'));
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: '-feeOverdue' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show list' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0]).toEqual(['/api/sis/insights/report', { columns: ['name', 'classLevel', 'feeOverdue'], filters: { classLevel: '9', feeOverdueOnly: true }, sort: '-feeOverdue' }]);
    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download spreadsheet' }));
    await waitFor(() => expect(downloadCsv).toHaveBeenCalledWith('student-report.csv', 'Name\r\nAsha Rao\r\n'));
  });

  it('saves a shared report and opens saved ones', async () => {
    get.mockImplementation((url: string) =>
      Promise.resolve({ data: url.endsWith('/report-fields') ? fields : [{ _id: 'r1', name: 'Fee chase', columns: ['name', 'feeOverdue'], filters: { feeOverdueOnly: true }, sort: '', shared: true, createdBy: 'u', createdByName: 'Meena' }] })
    );
    post.mockResolvedValue({ data: { _id: 'r2', name: 'Class list', columns: [], filters: {}, shared: true } });
    render(<ReportBuilder />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fee chase' }));
    expect((screen.getByLabelText('Fee overdue (₹)') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Admission no.') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save as new' }));
    fireEvent.change(screen.getByLabelText('Report name'), { target: { value: 'Class list' } });
    fireEvent.click(screen.getByLabelText('Share with the Office'));
    fireEvent.click(screen.getByRole('button', { name: 'Save report' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/insights/reports', expect.objectContaining({ name: 'Class list', shared: true, columns: ['name', 'feeOverdue'] })));
  });
});
