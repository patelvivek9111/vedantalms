import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/components/common/MobileAppShell', () => ({ MobileAppShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/pages/help/WaitingCount', () => ({ WaitingCount: () => null }));

import React from 'react';
import api from '@/services/api';
import { PlatformHome } from '@/pages/platform/PlatformHome';
import { Institutions } from '@/pages/platform/Institutions';
import { NewInstitution } from '@/pages/platform/NewInstitution';
import { InstitutionPage } from '@/pages/platform/InstitutionPage';

const mocked = api as unknown as Record<'get' | 'post' | 'patch' | 'put' | 'delete', ReturnType<typeof vi.fn>>;
const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } });

const stats = { people: 40, students: 30, teachers: 8, admins: 1, adminInvited: false, lastSignIn: null, maxPeople: 500, ticketsWithSchool: 0, ticketsWithUs: 0 };
const school = (over = {}) => ({
  _id: 's1', name: 'Hill School', code: 'HILL', institutionMode: 'school', timezone: 'Asia/Kolkata', planCode: 'standard',
  workflowState: 'active', createdAt: '2026-01-05T00:00:00Z', holdsPlatformAdmins: false, stats, ...over,
});
const detail = (over = {}) => ({ ...school(over), hosts: [], planLimits: { free: 50, starter: 200, standard: 500, enterprise: 5000 }, admins: [], invites: [], changes: [] });
const ticket = (id: string, subject: string, over = {}) => ({
  id, number: 1, subject, topic: 'fees', status: 'open', priority: 'high', level: 'platform', from: 'Meera Shah', school: 'Hill School',
  dueAt: new Date(Date.now() - 3600e3).toISOString(), tags: [], ...over,
});
const enquiry = { id: 'e1', name: 'Neha Patel', email: 'neha@hill.example.com', organization: 'Hilltop Public School', jobTitle: 'Principal', userCount: '500', extra: '', status: 'new', createdAt: '2026-01-05T00:00:00Z' };

function open(path: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/platform" element={<PlatformHome />} />
          <Route path="/admin/institutions" element={<Institutions />} />
          <Route path="/admin/institutions/new" element={<NewInstitution />} />
          <Route path="/admin/institutions/:id" element={<InstitutionPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => vi.resetAllMocks());

describe('Home', () => {
  const overview = {
    tickets: {
      open: 3,
      passedOn: { total: 1, rows: [ticket('t1', 'Receipt does not open', { escalatedBy: 'school' })] },
      late: { total: 1, rows: [ticket('t2', 'Cannot change the logo')] },
    },
    enquiries: { total: 1, rows: [enquiry] },
    schools: [school(), school({ _id: 's2', name: 'Lake College', workflowState: 'suspended' })],
  };

  it('puts what schools passed on first, then late ones, and schools that need a look on top', async () => {
    mocked.get.mockReturnValue(ok(overview));
    open('/admin/platform');
    expect(await screen.findByRole('heading', { name: '3 requests need a reply' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Passed on by schools1', 'Other late replies1', 'Asked about joining MySl8te1', 'Schools and colleges',
    ]);
    expect(within(screen.getByRole('region', { name: /Passed on/ })).getByRole('link', { name: /Receipt does not open/ })).toHaveAttribute('href', '/help/desk/t1');
    const rows = within(screen.getByRole('region', { name: 'Schools and colleges' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Lake College');
    expect(rows[0]).toHaveTextContent('Suspended');
  });

  it('starts a new school from an enquiry', async () => {
    mocked.get.mockReturnValue(ok(overview));
    open('/admin/platform');
    fireEvent.click(await screen.findByRole('link', { name: 'Create their account' }));
    expect(screen.getByLabelText('Name')).toHaveValue('Hilltop Public School');
    expect(screen.getByLabelText('Short code')).toHaveValue('HPS');
    mocked.post.mockReturnValue(ok({ account: school(), invite: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Create school' }));
    await waitFor(() => expect(mocked.post).toHaveBeenCalledWith('/platform/accounts', expect.objectContaining({ leadId: 'e1', adminEmail: 'neha@hill.example.com' })));
  });

  it('says so and offers another try when it cannot load', async () => {
    mocked.get.mockRejectedValue(new Error('x'));
    open('/admin/platform');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    mocked.get.mockReturnValue(ok({ tickets: { open: 0, passedOn: { total: 0, rows: [] }, late: { total: 0, rows: [] } }, enquiries: { total: 0, rows: [] }, schools: [] }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'No requests are waiting' })).toBeInTheDocument();
  });
});

describe('Institutions', () => {
  it('finds a school by code, and does not ask for an admin where MySl8te signs in', async () => {
    const none = { ...stats, admins: 0 };
    mocked.get.mockReturnValue(ok([school(), school({ _id: 's2', name: 'Maple', code: 'MAP', stats: none }), school({ _id: 's3', name: 'MySl8te', code: 'DEFAULT', stats: none, holdsPlatformAdmins: true })]));
    open('/admin/institutions');
    expect(await screen.findByRole('link', { name: /Maple/ })).toHaveTextContent('No admin yet');
    expect(screen.getByRole('link', { name: /DEFAULT/ })).toHaveTextContent('Active');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'hil' } });
    expect(screen.queryByRole('link', { name: /Maple/ })).not.toBeInTheDocument();
  });

  it('says what is missing before it sends anything, and shows why the server refused', async () => {
    open('/admin/institutions/new');
    fireEvent.click(screen.getByRole('button', { name: 'Create school' }));
    expect(screen.getByText('Enter the name of the school or college.')).toBeInTheDocument();
    expect(mocked.post).not.toHaveBeenCalled();
    type('Name', 'Hill School');
    mocked.post.mockRejectedValue({ response: { status: 409, data: { message: 'Account code already exists' } } });
    fireEvent.click(screen.getByRole('button', { name: 'Create school' }));
    expect(await screen.findByText('Account code already exists')).toBeInTheDocument();
  });
});

describe('One school', () => {
  it('asks before suspending, then offers to restore', async () => {
    let state = 'active';
    mocked.get.mockImplementation(() => ok(detail({ workflowState: state })));
    mocked.patch.mockImplementation((_url: string, body: { workflowState: string }) => {
      state = body.workflowState;
      return ok(school({ workflowState: state }));
    });
    open('/admin/institutions/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend access' }));
    expect(mocked.patch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Restore access' }));
    expect(await screen.findByRole('button', { name: 'Suspend access' })).toBeInTheDocument();
    expect(mocked.patch.mock.calls.map((c) => c[1])).toEqual([{ workflowState: 'suspended' }, { workflowState: 'active' }]);
  });

  it('cannot suspend the one MySl8te signs in through', async () => {
    mocked.get.mockReturnValue(ok(detail({ holdsPlatformAdmins: true })));
    open('/admin/institutions/s1');
    expect(await screen.findByText(/cannot be suspended/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspend access' })).not.toBeInTheDocument();
  });

  it('gives a link to pass on when an admin is invited', async () => {
    mocked.get.mockReturnValue(ok(detail()));
    mocked.post.mockReturnValue(ok({ email: 'a@hill.example.com', expiresAt: '2026-02-01T00:00:00Z', inviteUrl: 'https://x.example/accept-invite?token=1', emailed: false }));
    open('/admin/institutions/s1');
    fireEvent.change(await screen.findByLabelText('Invite an admin'), { target: { value: 'a@hill.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Invite' }));
    expect(await screen.findByLabelText('Invitation link')).toHaveValue('https://x.example/accept-invite?token=1');
  });
});
