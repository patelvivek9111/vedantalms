import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
}));
vi.mock('axios', () => ({ default: { patch: vi.fn().mockResolvedValue({ data: {} }), delete: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ logout: vi.fn(), user: { role: 'parent' } }) }));

vi.mock('@/services/api', () => ({ default: {}, getImageUrl: (path: string) => path }));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));

import axios from 'axios';
import { registrarGet, registrarPost } from '@/pages/registrar/registrarApi';
import { ParentHome } from '@/pages/parent/ParentHome';
import { ParentMessages } from '@/pages/ParentMessages';
import { homePathForRole, loginRedirectPath, isParentAllowedPath } from '@/utils/loginRedirect';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;

const axPatch = (axios as unknown as { patch: ReturnType<typeof vi.fn> }).patch;

const kids = [
  { _id: 'k1', firstName: 'Riya', classLabel: '5-B', admissionNumber: 'P-1', status: 'enrolled', relationship: 'mother', todayStatus: 'absent' },
  { _id: 'k2', firstName: 'Kabir', classLabel: '3-A', admissionNumber: 'P-2', status: 'enrolled', relationship: 'mother', todayStatus: null },
];

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation(async (path: string) => {
    if (path === '/api/parent/notices') return { data: [{ _id: 'n1', title: 'Diwali holidays', body: 'Closed 1-5 Nov', category: 'holiday', sentAt: '2027-10-20T10:00:00Z', readAt: null }] };
    if (path === '/api/parent/children') return { data: { guardian: { firstName: 'Meera' }, children: kids } };
    if (path.endsWith('/attendance')) return { data: { month: '2027-07', days: [{ date: '2027-07-05', status: 'absent' }], monthSummary: { percent: 0, daysCounted: 1 }, overall: { percent: 92.5, daysCounted: 40 } } };
    if (path.endsWith('/leave')) return { data: [] };
    if (path.endsWith('/messages')) return { data: [] };
    if (path.endsWith('/courses')) return { data: [{ courseId: 'c1', title: 'Office Test Maths', code: 'OTM', teacherName: 'Radha', teacherEmail: 'teacher@vidyalms.com' }] };
    if (path.endsWith('/consents')) return { data: [{ purpose: 'photo_publication', decision: null, decidedAt: null, method: null }] };
    if (path === '/api/sis/parent-messages')
      return { data: [{ _id: 't1', studentId: 'k1', subject: 'Homework', lastMessageAt: '2027-07-05T10:00:00Z', unread: true, closed: false, messages: [{ _id: 'm1', from: 'parent', body: 'Riya missed the sheet', at: '2027-07-05T10:00:00Z' }], student: { firstName: 'Riya', classLevel: '5', section: 'B' }, guardian: { firstName: 'Meera', phone: '98' } }] };
    return { data: [] };
  });
  post.mockResolvedValue({ data: { _id: 'new' } });
});

describe('Parent app', () => {
  it('greets the parent, shows each child and today’s attendance', async () => {
    render(<ParentHome />, { wrapper: MemoryRouter });
    await screen.findByText('Hello, Meera');
    expect(screen.getByText('Today: Absent')).toBeInTheDocument();
    fireEvent.click(await screen.findByText('Diwali holidays'));
    expect(screen.getByText('Closed 1-5 Nov')).toBeInTheDocument();
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/parent/notices/n1/read'));
    fireEvent.click(screen.getByRole('tab', { name: 'Attendance' }));
    expect(await screen.findByText('92.5%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Kabir' }));
    expect(await screen.findByText('Today: not marked yet')).toBeInTheDocument();
  });

  it('sends a leave request, a message and a consent for the chosen child', async () => {
    render(<ParentHome />, { wrapper: MemoryRouter });
    await screen.findByText('Hello, Meera');
    fireEvent.click(screen.getByRole('tab', { name: 'Leave' }));
    fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: 'Fever' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Sent to the class teacher.');
    expect(post).toHaveBeenCalledWith('/api/parent/children/k1/leave', expect.objectContaining({ reason: 'Fever', type: 'sick' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Messages' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Message a teacher' }));
    fireEvent.change(await screen.findByLabelText('Course'), { target: { value: 'c1' } });
    expect(screen.getByText(/teacher@vidyalms.com/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Bus' } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Late today' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/parent/children/k1/messages', { subject: 'Bus', body: 'Late today', courseId: 'c1' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Consent' }));
    fireEvent.click(await screen.findByRole('button', { name: 'I do not agree' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/parent/children/k1/consents', { purpose: 'photo_publication', decision: 'refused' }));
  });

  it('explains when the login is not linked yet', async () => {
    get.mockRejectedValueOnce({ response: { data: { message: 'Your login is not linked to a child yet. Please contact the school office.' } } });
    render(<ParentHome />, { wrapper: MemoryRouter });
    await screen.findByText(/not linked to a child yet/);
  });
});

describe('Staff: messages from parents', () => {
  it('opens a thread, marks it read and replies', async () => {
    render(<ParentMessages />);
    // An unread message is not opened, or marked as read, until someone clicks it.
    const row = await screen.findByText('Homework');
    expect(screen.queryByLabelText('Reply')).toBeNull();
    expect(axPatch).not.toHaveBeenCalled();
    fireEvent.click(row);
    expect(within(screen.getByRole('region', { name: 'Conversation' })).getByText('Riya missed the sheet')).toBeInTheDocument();
    await waitFor(() => expect(axPatch).toHaveBeenCalledWith('/api/sis/parent-messages/t1', { read: true }, { headers: {} }));
    fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Sending it home' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/parent-messages/t1', { body: 'Sending it home' }));
    await waitFor(() => expect((screen.getByLabelText('Reply') as HTMLTextAreaElement).value).toBe(''));
  });

  it('keeps the draft when sending fails, and searches by student', async () => {
    render(<ParentMessages />);
    fireEvent.click(await screen.findByText('Homework'));
    fireEvent.change(screen.getByLabelText('Reply'), { target: { value: 'Sending it home' } });
    post.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect((screen.getByLabelText('Reply') as HTMLTextAreaElement).value).toBe('Sending it home');

    const list = within(screen.getByRole('region', { name: 'Conversation list' }));
    fireEvent.change(screen.getByLabelText('Search messages from parents'), { target: { value: '5-B' } });
    expect(list.getByText('Homework')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search messages from parents'), { target: { value: 'Kabir' } });
    expect(list.getByText('No messages match')).toBeInTheDocument();
  });
});

describe('Parent routing', () => {
  it('sends parents to the parent app and keeps them there', () => {
    expect(homePathForRole('parent')).toBe('/parent');
    expect(isParentAllowedPath('/parent')).toBe(true);
    expect(isParentAllowedPath('/accept-invite')).toBe(true);
    expect(isParentAllowedPath('/dashboard')).toBe(false);
    expect(isParentAllowedPath('/parent-messages')).toBe(false);
    expect(loginRedirectPath({ from: { pathname: '/courses/1' } }, 'parent')).toBe('/parent');
    expect(loginRedirectPath({ from: { pathname: '/dashboard' } }, 'teacher')).toBe('/dashboard');
  });
});
