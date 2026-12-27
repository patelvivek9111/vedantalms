import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));
vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
const auth = { role: 'registrar' };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: auth, logout: vi.fn() }) }));

import axios from 'axios';
import { registrarGet, registrarPatch, registrarPost } from '@/pages/registrar/registrarApi';
import { LibraryDesk, MyLibrary } from '@/pages/campus/LibraryDesk';
import { HostelDesk } from '@/pages/campus/HostelDesk';
import { StoresDesk } from '@/pages/campus/StoresDesk';
import { Campus } from '@/pages/campus/Campus';
import { CampusTab } from '@/pages/parent/ParentHome';
import { Welfare } from '@/pages/welfare/Welfare';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;
const ax = axios as unknown as { put: ReturnType<typeof vi.fn> };

const stu = { _id: 's1', firstName: 'Asha', lastName: 'Rao', admissionNumber: 'A1' };
const due = new Date(Date.now() + 7 * 86400000).toISOString();
const loan = (over = {}) => ({ _id: 'l1', title: 'Wings of Fire', accession: 'ACC00001', student: stu, staffName: '', issuedAt: new Date().toISOString(), dueAt: due, returnedAt: null, renewals: 0, lost: false, fine: 0, fineSoFar: 0, finePaid: false, fineWaivedReason: '', ...over });

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'registrar';
});

describe('Library desk', () => {
  it('issues by accession and admission number, and returns a lost book', async () => {
    get.mockResolvedValue({ data: [] });
    post.mockResolvedValueOnce({ data: { ...loan(), borrower: 'Asha Rao' } }).mockResolvedValueOnce({ data: loan({ fine: 35000 }) });
    render(<LibraryDesk />);
    fireEvent.change(screen.getByLabelText('Accession number'), { target: { value: 'acc00001' } });
    fireEvent.change(screen.getByLabelText('Admission number'), { target: { value: 'A1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Issue book' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/library/issue', { accession: 'ACC00001', admissionNumber: 'A1' }));
    expect(await screen.findByText(/lent to Asha Rao/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Accession number to return'), { target: { value: 'ACC00001' } });
    fireEvent.click(screen.getByLabelText(/The book is lost/));
    fireEvent.click(screen.getByRole('button', { name: 'Return book' }));
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/sis/library/return', { accession: 'ACC00001', lost: true }));
    expect(await screen.findByText(/Fine ₹350/)).toBeTruthy();
  });

  it('adds a book with its price in paise, and only the admin sees the rules tab', async () => {
    get.mockResolvedValue({ data: [] });
    post.mockResolvedValue({ data: {} });
    const { unmount } = render(<LibraryDesk />);
    expect(screen.queryByRole('tab', { name: 'Rules' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Catalogue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New book' }));
    fireEvent.change(screen.getByLabelText('Title *'), { target: { value: 'Wings of Fire' } });
    fireEvent.change(screen.getByLabelText('Price (₹)'), { target: { value: '299.5' } });
    fireEvent.change(screen.getByLabelText('Copies to add'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save book' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1]).toMatchObject({ title: 'Wings of Fire', price: 29950, addCopies: 3 });
    unmount();
    auth.role = 'admin';
    render(<LibraryDesk />);
    expect(screen.getByRole('tab', { name: 'Rules' })).toBeTruthy();
  });

  it('lets a student renew a book', async () => {
    get.mockResolvedValue({ data: { loans: [loan()], rules: {} } });
    post.mockResolvedValue({ data: loan() });
    render(<MemoryRouter><MyLibrary /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Renew Wings of Fire' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/library/loans/l1/renew'));
  });
});

describe('Hostel desk', () => {
  it('saves a hostel with rooms and a mess menu', async () => {
    get.mockResolvedValue({ data: [] });
    post.mockResolvedValue({ data: {} });
    render(<HostelDesk />);
    fireEvent.click(await screen.findByRole('button', { name: 'New hostel' }));
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Girls hostel' } });
    fireEvent.change(screen.getByLabelText('For'), { target: { value: 'girls' } });
    fireEvent.change(screen.getByLabelText('Room 1 number'), { target: { value: '101' } });
    fireEvent.change(screen.getByLabelText('Room 1 beds'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Monday Lunch'), { target: { value: 'Rice, dal' } });
    fireEvent.change(screen.getByLabelText('Mess fee a year (₹)'), { target: { value: '30000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save hostel' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/api/sis/hostels');
    expect(body).toMatchObject({ name: 'Girls hostel', gender: 'girls', messFee: 3000000 });
    expect(body.rooms).toEqual([expect.objectContaining({ number: '101', beds: 3 })]);
    expect(body.menu).toEqual([{ day: 1, meal: 'lunch', items: 'Rice, dal' }]);
  });

  it('approves an out-pass a parent asked for', async () => {
    get.mockResolvedValue({ data: [{ _id: 'op1', studentId: 's1', student: stu, from: due, to: due, reason: 'Wedding', status: 'requested', requestedByParent: true }] });
    post.mockResolvedValue({ data: {} });
    render(<HostelDesk />);
    fireEvent.click(screen.getByRole('tab', { name: 'Out-passes' }));
    expect(await screen.findByText('asked by parent')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/hostel/out-passes/op1', { step: 'approve' }));
  });
});

describe('Stores', () => {
  const pr = { _id: 'p1', number: 'PR/0001', title: 'Lab chairs', reason: '', lines: [], total: 500000, status: 'pending', decisionNote: '', vendor: '', requestedByName: 'Meena', decidedByName: '', createdAt: due };
  it('only the admin can approve a purchase request', async () => {
    get.mockResolvedValue({ data: [pr] });
    post.mockResolvedValue({ data: {} });
    const { unmount } = render(<StoresDesk />);
    expect(await screen.findByText('Lab chairs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve PR/0001' })).toBeNull();
    unmount();
    auth.role = 'admin';
    render(<StoresDesk />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve PR/0001' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/stores/requests/p1', { step: 'approve' }));
  });

  it('records an asset with its cost in paise', async () => {
    get.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/assets') ? { rows: [], totalCost: 0, count: 0 } : [] }));
    post.mockResolvedValue({ data: {} });
    render(<StoresDesk />);
    fireEvent.click(screen.getByRole('tab', { name: 'Assets' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New asset' }));
    fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Projector' } });
    fireEvent.change(screen.getByLabelText('Cost (₹)'), { target: { value: '45000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save asset' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0]).toBe('/api/sis/stores/assets');
    expect(post.mock.calls[0][1]).toMatchObject({ name: 'Projector', cost: 4500000, status: 'in_use' });
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('Teacher campus page', () => {
  it('shows the library desk only to librarians', async () => {
    get.mockImplementation((url: string) => Promise.resolve({ data: url.endsWith('/welfare/me') ? { office: false, admin: false, counsellor: false, nurse: false, librarian: true, warden: false } : [] }));
    auth.role = 'teacher';
    render(<Campus />);
    expect(await screen.findByRole('tab', { name: 'Library' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Hostel' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Purchase requests' })).toBeTruthy();
  });
});

describe('Parent hostel and library', () => {
  it('shows the bed, today’s menu and books, and asks for an out-pass', async () => {
    get.mockResolvedValue({
      data: {
        hostel: { name: 'Girls hostel', wardenName: 'Lata', wardenPhone: '98', room: '101', bed: 2, todayMenu: [{ meal: 'lunch', items: 'Rice, dal' }], leaves: [] },
        library: [{ _id: 'l1', title: 'Wings of Fire', dueAt: due, returnedAt: null, fine: 500 }],
      },
    });
    post.mockResolvedValue({ data: {} });
    render(<CampusTab id="s1" />);
    expect(await screen.findByText(/room 101, bed 2/)).toBeTruthy();
    expect(document.body.textContent).toContain('Lunch: Rice, dal');
    expect(document.body.textContent).toContain('fine ₹5');
    fireEvent.change(screen.getByLabelText('Leaving'), { target: { value: '2026-12-20T10:00' } });
    fireEvent.change(screen.getByLabelText('Back by'), { target: { value: '2026-12-22T18:00' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Wedding' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0]).toBe('/api/parent/children/s1/out-pass');
    expect(post.mock.calls[0][1].reason).toBe('Wedding');
  });
});

describe('Staff duties', () => {
  it('lets the admin make someone the librarian', async () => {
    auth.role = 'admin';
    get.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.endsWith('/welfare/me')
          ? { office: true, admin: true, counsellor: false, nurse: false }
          : url.endsWith('/welfare/staff')
            ? { counsellorIds: [], nurseIds: [], staff: [{ _id: 'u1', name: 'Meena', email: 'm@x', role: 'teacher' }] }
            : [],
      })
    );
    ax.put.mockResolvedValue({ data: { data: { counsellorIds: [], nurseIds: [], librarianIds: ['u1'], wardenIds: [], staff: [] } } });
    render(<Welfare />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Staff duties' }));
    fireEvent.click(await screen.findByLabelText('Librarian: Meena'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(ax.put).toHaveBeenCalled());
    expect(ax.put.mock.calls[0][1]).toMatchObject({ librarianIds: ['u1'], wardenIds: [] });
  });
});
