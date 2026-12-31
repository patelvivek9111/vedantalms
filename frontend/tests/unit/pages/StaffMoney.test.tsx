import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

let role = 'admin';
vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role }, logout: vi.fn() }) }));

import axios from 'axios';
import { downloadCsv, registrarGet, registrarPost, registrarPatch } from '@/pages/registrar/registrarApi';
import { StaffDesk } from '@/pages/staff/StaffDesk';
import { PayrollDesk } from '@/pages/staff/PayrollDesk';
import { BooksDesk } from '@/pages/staff/BooksDesk';
import { MyStaff } from '@/pages/staff/MyStaff';
import { inr, toPaise } from '@/pages/staff/hrApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;
const ax = axios as unknown as { put: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };

const staff = { _id: 's1', employeeCode: 'EMP0001', firstName: 'Meena', lastName: 'Rao', designation: 'TGT Maths', status: 'active', staffType: 'teaching' };
const route = (map: Record<string, unknown>) =>
  get.mockImplementation((url: string) => {
    const key = Object.keys(map).find((k) => url === k || url.startsWith(`${k}?`)) ?? Object.keys(map).find((k) => url.startsWith(k));
    return key ? Promise.resolve({ data: map[key] }) : Promise.reject(new Error(`unexpected ${url}`));
  });

beforeEach(() => {
  vi.clearAllMocks();
  role = 'admin';
});

describe('money helpers', () => {
  it('formats paise as rupees and reads typed rupees', () => {
    expect(inr(1250050)).toBe('₹12,500.50');
    expect(inr(300000000)).toBe('₹30,00,000');
    expect(toPaise('12,500.50')).toBe(1250050);
    expect(toPaise('')).toBe(0);
  });
});

describe('Staff desk', () => {
  it('lists staff and opens a record with bank details for the admin', async () => {
    route({ '/api/hr/staff/s1/month': { workingDays: 25, present: 23, paidLeave: 1, unpaidLeave: 0, absent: 1, halfDays: 0, unrecordedLeave: 0, lopDays: 1, paidDays: 24 }, '/api/hr/staff/s1': { ...staff, bank: { accountNumber: '123456789012' }, ids: { pan: 'ABCDE1234F' }, documents: [] }, '/api/hr/staff': [staff], '/api/hr/settings': { documentTypes: ['PAN card'] } });
    render(<StaffDesk />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByText('Meena Rao'));
    expect(await screen.findByDisplayValue('123456789012')).toBeTruthy();
    expect(document.body.textContent).toContain('25 working days');
    expect(screen.getByText('Appraisals')).toBeTruthy();
  });

  it('hides bank details, appraisals and settings from the Office', async () => {
    role = 'registrar';
    route({ '/api/hr/staff/s1/month': null, '/api/hr/staff/s1': staff, '/api/hr/staff': [staff], '/api/hr/settings': { documentTypes: [] } });
    render(<StaffDesk />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByText('Meena Rao'));
    await screen.findByDisplayValue('Meena');
    expect(screen.queryByText(/Bank and statutory details/)).toBeNull();
    expect(screen.queryByText('Appraisals')).toBeNull();
    expect(screen.getByText('Staff register')).toBeTruthy();
  });

  it('approves leave', async () => {
    route({ '/api/hr/staff': [staff], '/api/hr/leave': [{ _id: 'l1', staffId: 's1', staff, typeCode: 'CL', from: '2026-12-20', to: '2026-12-21', days: 2, reason: 'Wedding', status: 'requested', halfDay: false }] });
    post.mockResolvedValue({ data: {} });
    render(<StaffDesk />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByText('Leave'));
    fireEvent.click(await screen.findByText('Approve'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/hr/leave/l1', { status: 'approved', note: '' }));
  });
});

describe('Payroll desk', () => {
  const run = { _id: 'r1', month: '2026-11', status: 'locked', totals: { count: 1, gross: 2760000, deductions: 218700, net: 2541300, employerPf: 0, employerEsi: 0, tds: 0, pt: 20000 } };
  const slip = { _id: 'p1', runId: 'r1', staffId: 's1', month: '2026-11', staff: { employeeCode: 'EMP0001', name: 'Meena Rao' }, days: { working: 25, paid: 23, lop: 2 }, earnings: [{ code: 'BASIC', name: 'Basic', full: 1500000, amount: 1380000 }], deductions: [{ code: 'PF', name: 'Provident fund', amount: 198700 }], adjustments: [], statutory: {}, gross: 2760000, totalDeductions: 218700, net: 2541300, onHold: false };
  it('opens a locked month and downloads the bank sheet with a warning for missing details', async () => {
    route({ '/api/hr/payroll/runs/r1/bank-file': { filename: 'salary-2026-11.csv', text: 'x', missing: ['Ravi'] }, '/api/hr/payroll/runs/r1': { run, payslips: [slip] }, '/api/hr/payroll/runs': [run] });
    render(<PayrollDesk />);
    fireEvent.click(await screen.findByText('November 2026'));
    expect(await screen.findByText('23 / 25')).toBeTruthy();
    fireEvent.click(screen.getByText('Bank transfer sheet'));
    await waitFor(() => expect(downloadCsv).toHaveBeenCalledWith('salary-2026-11.csv', 'x'));
    expect(await screen.findByText(/missing: Ravi/)).toBeTruthy();
  });

  it('lets only the admin lock a draft month', async () => {
    role = 'accountant';
    const draft = { ...run, status: 'draft' };
    route({ '/api/hr/payroll/runs/r1': { run: draft, payslips: [slip] }, '/api/hr/payroll/runs': [draft] });
    render(<PayrollDesk />);
    fireEvent.click(await screen.findByText('November 2026'));
    expect(await screen.findByText(/school admin locks the month/)).toBeTruthy();
    expect(screen.queryByText('Lock this month')).toBeNull();
  });

  it('splits a gross salary and saves it', async () => {
    route({ '/api/hr/payroll/suggest': [{ code: 'BASIC', name: 'Basic', kind: 'earning', amount: 1500000, pfWage: true }, { code: 'HRA', name: 'House rent allowance', kind: 'earning', amount: 1500000 }], '/api/hr/payroll/structures': { templates: [], staff: [{ staff, structure: null, monthlyGross: 0 }] }, '/api/hr/payroll/runs': [] });
    post.mockResolvedValue({ data: {} });
    render(<PayrollDesk />);
    fireEvent.click(screen.getByText('Salaries'));
    fireEvent.click(await screen.findByText('Meena Rao'));
    fireEvent.change(screen.getByLabelText('Monthly gross (₹)'), { target: { value: '30000' } });
    fireEvent.click(screen.getByText('Split it for me'));
    expect(await screen.findByText('Monthly gross: ₹30,000')).toBeTruthy();
    fireEvent.click(screen.getByText('Save salary'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/hr/payroll/structures', expect.objectContaining({ staffId: 's1', components: expect.arrayContaining([expect.objectContaining({ code: 'BASIC', amount: 1500000 })]) })));
  });
});

describe('Accounts', () => {
  const chart = [
    { _id: 'a1', code: '1010', name: 'Bank account', type: 'asset', group: 'Cash and bank', key: 'bank', isBank: true, openingBalance: 0, active: true, balance: 48834100 },
    { _id: 'a2', code: '3000', name: 'Capital / corpus fund', type: 'equity', group: 'Funds', key: 'capital', isBank: false, openingBalance: 0, active: true, balance: 50000000 },
    { _id: 'a3', code: '5120', name: 'Repairs and maintenance', type: 'expense', group: 'Running costs', key: '', isBank: false, openingBalance: 0, active: true, balance: 1180000 },
  ];
  it('shows balances and blocks an unbalanced voucher', async () => {
    route({ '/api/accounts/chart': chart, '/api/accounts/vouchers': { rows: [], total: 0, page: 1, pages: 0 } });
    render(<BooksDesk />);
    expect(await screen.findByText('₹4,88,341')).toBeTruthy();
    fireEvent.click(screen.getByText('Vouchers'));
    fireEvent.click(await screen.findByText('New voucher'));
    const accounts = screen.getAllByLabelText('Account');
    fireEvent.change(accounts[0], { target: { value: 'a1' } });
    fireEvent.change(accounts[1], { target: { value: 'a2' } });
    fireEvent.change(screen.getAllByLabelText('Debit')[0], { target: { value: '100' } });
    fireEvent.change(screen.getAllByLabelText('Credit')[1], { target: { value: '99' } });
    expect((screen.getByText('Save voucher') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getAllByLabelText('Credit')[1], { target: { value: '100' } });
    post.mockResolvedValue({ data: { _id: 'v1' } });
    fireEvent.click(screen.getByText('Save voucher'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/accounts/vouchers', expect.objectContaining({ lines: [expect.objectContaining({ accountId: 'a1', debit: 10000 }), expect.objectContaining({ accountId: 'a2', credit: 10000 })] })));
  });

  it('shows the bank difference and the audit checks', async () => {
    route({
      '/api/accounts/chart': chart,
      '/api/accounts/bank': { banks: [{ _id: 'a1', code: '1010', name: 'Bank account' }], bank: { _id: 'a1', code: '1010', name: 'Bank account' }, bookBalance: 48840000, statementBalance: 48834100, statementDate: '2026-11-30', matchedCount: 2, unmatchedStatement: [{ _id: 'b1', date: '2026-11-30', description: 'CHARGES', reference: '', amount: -5900, balance: 48834100 }], unmatchedBook: [] },
      '/api/accounts/reports/income-expenditure': { income: [], expense: [], totalIncome: 0, totalExpense: 0, surplus: 0 },
      '/api/accounts/reports/audit': { fees: { receipts: 3, collected: 100000, missingReceipts: ['R/1'], missingCount: 1, voidNotReversed: [] }, payroll: { lockedMonths: 1, missingPayroll: [] }, trialBalance: { debit: 1, credit: 1, balanced: true }, manualVouchers: [], reversals: 0, closedUpTo: null, allClear: false },
    });
    render(<BooksDesk />);
    fireEvent.click(await screen.findByText('Bank'));
    expect(await screen.findByText('CHARGES', { exact: false })).toBeTruthy();
    expect(document.body.textContent).toContain('-₹59');
    fireEvent.click(screen.getByText('Reports'));
    fireEvent.change(await screen.findByLabelText('Report'), { target: { value: 'audit' } });
    expect(await screen.findByText(/1 fee receipts are not in the books: R\/1/)).toBeTruthy();
  });
});

describe('My work', () => {
  it('shows leave balance and sends a request; payslips list locked months', async () => {
    role = 'teacher';
    route({
      '/api/hr/me': { staff, month: '2026-12', balances: { year: '2026-27', types: [{ code: 'CL', name: 'Casual leave', paid: true, allowed: 12, used: 2, pending: 0, left: 10 }] }, attendance: { workingDays: 12, present: 12, lopDays: 0 }, leave: [], appraisal: null },
      '/api/hr/payslips/mine': [{ _id: 'p1', month: '2026-11', net: 2541300, staff: { name: 'Meena Rao', employeeCode: 'EMP0001', bankAccount: '••••9012' }, days: { working: 25, paid: 23, lop: 2 }, earnings: [], deductions: [], gross: 0, totalDeductions: 0 }],
    });
    post.mockResolvedValue({ data: { days: 1 } });
    render(<MyStaff />);
    expect(await screen.findByText('10')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Doctor' } });
    fireEvent.click(screen.getByText('Send request'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/hr/leave', expect.objectContaining({ typeCode: 'CL', reason: 'Doctor' })));
    fireEvent.click(screen.getByText('Payslips'));
    fireEvent.click(await screen.findByText('November 2026'));
    expect(await screen.findByText(/paid to ••••9012/)).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
    expect(ax.put).not.toHaveBeenCalled();
  });
});
