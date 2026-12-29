import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
}));
vi.mock('axios', () => ({ default: { delete: vi.fn().mockResolvedValue({ data: {} }) } }));
const auth = { user: { role: 'registrar' } };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { registrarGet, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarCirculars } from '@/pages/registrar/RegistrarCirculars';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;

const sent = { _id: 'c1', title: 'Diwali holidays', body: 'Closed', category: 'holiday', scope: 'school', classGroupIds: [], groups: ['parents'], channels: ['in_app', 'email'], status: 'sent', sentAt: '2027-10-20T10:00:00Z', recipientCount: 40, readCount: 12 };
const report = {
  circular: sent, total: 40, read: 12, page: 1, pages: 1,
  channels: { in_app: { sent: 30, failed: 0, skipped: 10 }, email: { sent: 25, failed: 1, skipped: 14 } },
  rows: [{ _id: 'd1', group: 'parents', name: 'Meera', email: 'm@x', phone: '', userId: 'u1', readAt: null, channels: [{ channel: 'in_app', status: 'sent' }, { channel: 'email', status: 'failed', reason: 'Bounced' }] }],
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.role = 'registrar';
  get.mockImplementation(async (path: string) => {
    if (path === '/api/sis/circulars') return { data: [sent] };
    if (path === '/api/sis/classes') return { data: [{ _id: 'g1', label: '6-A' }] };
    if (path === '/api/sis/attendance/my-classes') return { data: [{ _id: 'g1', label: '6-A', isClassTeacher: true }, { _id: 'g2', label: '7-B', isClassTeacher: false }] };
    if (path === '/api/sis/message-templates') return { data: [{ _id: 't1', name: 'PTM', title: 'Parent-teacher meeting', body: 'Saturday 10 am', category: 'event' }] };
    if (path.endsWith('/report')) return { data: report };
    return { data: [] };
  });
  post.mockImplementation(async (path: string) => {
    if (path === '/api/sis/circulars/preview') return { data: { total: 42, byGroup: { parents: 30, students: 12, staff: 0 }, withAppLogin: 20, withEmail: 35, withPhone: 40, smsReady: false, whatsappReady: false } };
    if (path === '/api/sis/circulars') return { data: { _id: 'new' } };
    if (path.endsWith('/send')) return { data: report };
    return { data: {} };
  });
});

describe('Circulars (Office)', () => {
  it('lists sent circulars with read counts and opens the delivery log', async () => {
    render(<RegistrarCirculars />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByText('Diwali holidays'));
    expect(await screen.findByRole('table', { name: 'Delivery log' })).toBeInTheDocument();
    expect(screen.getByText('12/40')).toBeInTheDocument();
    expect(screen.getByTitle('Bounced')).toBeInTheDocument();
  });

  it('writes from a template, previews the audience and sends', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<RegistrarCirculars />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole('tab', { name: 'Write' }));
    fireEvent.change(await screen.findByLabelText('Template'), { target: { value: 't1' } });
    expect(screen.getByLabelText('Title')).toHaveValue('Parent-teacher meeting');
    fireEvent.click(screen.getByLabelText('Students'));
    await screen.findByText(/Goes to 42 people/);
    expect(screen.getAllByText('not set up yet')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/circulars/new/send'));
    expect(post).toHaveBeenCalledWith('/api/sis/circulars', expect.objectContaining({ title: 'Parent-teacher meeting', groups: ['parents', 'students'], scope: 'school' }));
    expect(await screen.findByRole('table', { name: 'Delivery log' })).toBeInTheDocument();
  });

  it('gives class teachers only their own classes and no staff or templates tab', async () => {
    auth.user.role = 'teacher';
    render(<RegistrarCirculars />, { wrapper: MemoryRouter });
    expect(screen.queryByRole('tab', { name: 'Templates' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Write' }));
    expect(await screen.findByLabelText('6-A')).toBeInTheDocument();
    expect(screen.queryByLabelText('7-B')).toBeNull();
    expect(screen.queryByLabelText('Staff')).toBeNull();
    expect(screen.queryByLabelText('Whole school')).toBeNull();
  });
});
