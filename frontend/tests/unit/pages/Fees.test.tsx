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
vi.mock('axios', () => ({ default: { put: vi.fn().mockResolvedValue({ data: { data: {} } }), get: vi.fn().mockResolvedValue({ data: new Blob(['x']) }) } }));
const auth = { user: { role: 'accountant' }, logout: vi.fn() };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { registrarGet, registrarPost, downloadCsv } from '@/pages/registrar/registrarApi';
import { FeesDesk } from '@/pages/fees/FeesDesk';
import { ParentFees } from '@/pages/parent/ParentFees';
import { homePathForRole, isAccountantAllowedPath, loginRedirectPath } from '@/utils/loginRedirect';
import { inr, toPaise } from '@/pages/fees/feesApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;

const asha = { _id: 's1', firstName: 'Asha', admissionNumber: 'F-1', classLevel: '4', section: 'A' };
const bill = (over = {}) => ({
  _id: 'b1', label: 'Class 4: Term 1', dueDate: '2027-04-10', total: 718000, paid: 0, waived: 0, balance: 718000, lateFeeDue: 5000, overdue: true, status: 'open',
  lines: [{ feeHeadId: 'h1', name: 'Tuition', amount: 600000, concession: 0, gstRate: 0, gst: 0, total: 600000 }, { feeHeadId: 'h2', name: 'Transport', amount: 100000, concession: 0, gstRate: 18, gst: 18000, total: 118000 }],
  ...over,
});
const ledger = (over = {}) => ({
  student: asha,
  summary: { billed: 718000, paid: 0, balance: 718000, overdue: 718000, lateFeeDue: 5000 },
  bills: [bill()],
  payments: [],
  concessions: [],
  entries: [],
  hold: { onHold: false, overdue: 718000, threshold: 0, automatic: false, override: null },
  ...over,
});
const receipt = {
  _id: 'p1', receiptNumber: 'RCPT/2728/00001', studentId: 's1', paidOn: '2027-04-20', mode: 'cash', amount: 723000, status: 'valid', payerName: 'Mom',
  allocations: [{ demandId: 'b1', label: 'Class 4: Term 1', amount: 718000, lateFee: 5000 }],
  student: asha,
  school: { name: 'Sunrise School', address: '', gstin: '29ABCDE1234F1Z5', pan: '', footer: '' },
  gst: { lines: [{ name: 'Transport', gstRate: 18, taxable: 100000, gst: 18000, cgst: 9000, sgst: 9000 }], gstTotal: 18000, gstin: '29ABCDE1234F1Z5' },
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.role = 'accountant';
  get.mockImplementation(async (path: string) => {
    if (path === '/api/fees/summary') return { data: { collected: 723000, byMode: [{ _id: 'cash', amount: 723000, count: 1 }], byDay: [{ _id: '2027-04-20', amount: 723000 }], overdue: { amount: 900000, students: 3 }, upcoming: { amount: 0, students: 0 } } };
    if (path === '/api/fees/gateway') return { data: { online: false } };
    if (path === '/api/fees/students') return { data: [asha] };
    if (path === '/api/fees/heads') return { data: [{ _id: 'h1', name: 'Tuition', gstRate: 0, active: true }, { _id: 'h2', name: 'Transport', gstRate: 18, active: true }] };
    if (path === '/api/fees/students/s1/ledger') return { data: ledger() };
    if (path === '/api/fees/classes') return { data: [{ _id: 'c', classLevel: '4', section: 'A' }] };
    if (path === '/api/fees/dues') return { data: { total: 718000, lateFees: 5000, students: 1, rows: [{ studentId: 's1', balance: 718000, lateFee: 5000, bills: 1, oldestDue: '2027-04-10', lastRemindedAt: null, student: asha, contact: { firstName: 'Mom', phone: '98' } }] } };
    if (path === '/api/fees/structures') return { data: [] };
    if (path === '/api/fees/settings') return { data: { legalName: '', address: '', gstin: '', stateCode: '', pan: '', receiptPrefix: 'RCPT', receiptFooter: '', cashLedger: 'Cash', bankLedger: 'Bank', holdThreshold: 0 } };
    if (path === '/api/parent/children/s1/fees') return { data: { ...ledger(), online: true } };
    return { data: [] };
  });
  post.mockImplementation(async (path: string) => {
    if (path === '/api/fees/payments') return { data: receipt };
    if (path === '/api/fees/reminders') return { data: { students: 1, inApp: 1, emails: 1, skippedRecentlyReminded: 0 } };
    if (path === '/api/parent/children/s1/fees/orders') return { data: { provider: 'razorpay', keyId: 'rzp_test', orderId: 'order_1', amount: 723000, currency: 'INR' } };
    return { data: {} };
  });
});

describe('Money helpers', () => {
  it('formats paise as rupees and back', () => {
    expect(inr(723000)).toBe('₹7,230.00');
    expect(toPaise('7,230.50')).toBe(723050);
  });
});

describe('Fees desk', () => {
  it('shows the overview and takes a payment at the counter, then the receipt', async () => {
    render(<FeesDesk standalone />, { wrapper: MemoryRouter });
    expect((await screen.findAllByText('₹7,230.00')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Online payment is not switched on yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Collect' }));
    fireEvent.change(screen.getByLabelText('Find student'), { target: { value: 'Ash' } });
    fireEvent.click(await screen.findByText('Asha'));
    await screen.findByText('Take a payment');
    expect(screen.getByLabelText('Amount')).toHaveValue('7230');
    fireEvent.change(screen.getByLabelText('Payer name'), { target: { value: 'Mom' } });
    fireEvent.click(screen.getByRole('button', { name: /Record ₹7,230.00/ }));
    await screen.findByText('No. RCPT/2728/00001');
    expect(post).toHaveBeenCalledWith('/api/fees/payments', expect.objectContaining({ studentId: 's1', amount: 723000, mode: 'cash', payerName: 'Mom', demandIds: ['b1'] }));
    expect(screen.getByText('Fee receipt / Tax invoice')).toBeInTheDocument();
    expect(screen.getAllByText('₹90.00')).toHaveLength(2);
  });

  it('lists dues, downloads them and sends reminders', async () => {
    render(<FeesDesk standalone />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByRole('tab', { name: 'Dues' }));
    const table = await screen.findByRole('table', { name: 'Dues' });
    expect(within(table).getByText('Asha')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download list' }));
    expect(downloadCsv).toHaveBeenCalledWith(expect.stringMatching(/^fee-dues-/), expect.stringContaining('"F-1","Asha","4-A","7180.00","50.00"'));
    fireEvent.click(screen.getByRole('button', { name: 'Remind everyone in this list' }));
    await screen.findByText(/Reminders sent for 1 students/);
  });

  it('is view-only for Office staff', async () => {
    auth.user.role = 'registrar';
    render(<FeesDesk />, { wrapper: MemoryRouter });
    expect(await screen.findByText('Bills, payments and dues (view only).')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Collect' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Find a student' }));
    fireEvent.change(screen.getByLabelText('Find student'), { target: { value: 'Ash' } });
    fireEvent.click(await screen.findByText('Asha'));
    await screen.findByText('Bills');
    expect(screen.queryByText('Take a payment')).toBeNull();
  });
});

describe('Parent fees', () => {
  it('shows what is due and pays online through the gateway', async () => {
    const open = vi.fn();
    let handler: ((r: unknown) => Promise<void>) | undefined;
    (window as unknown as { Razorpay: unknown }).Razorpay = function Razorpay(opts: { handler: (r: unknown) => Promise<void> }) {
      handler = opts.handler;
      return { open, on: vi.fn() };
    };
    render(<ParentFees id="s1" childName="Asha" />);
    fireEvent.click(await screen.findByRole('button', { name: /Pay ₹7,230.00 online/ }));
    await waitFor(() => expect(open).toHaveBeenCalled());
    await handler!({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
    expect(post).toHaveBeenCalledWith('/api/parent/fees/verify', { orderId: 'order_1', paymentId: 'pay_1', signature: 'sig' });
    await screen.findByText(/Payment received/);
  });
});

describe('Accountant routing', () => {
  it('sends accountants to the fees desk and keeps them there', () => {
    expect(homePathForRole('accountant')).toBe('/fees');
    expect(isAccountantAllowedPath('/fees')).toBe(true);
    expect(isAccountantAllowedPath('/dashboard')).toBe(false);
    expect(loginRedirectPath({ from: { pathname: '/courses' } }, 'accountant')).toBe('/fees');
  });
});
