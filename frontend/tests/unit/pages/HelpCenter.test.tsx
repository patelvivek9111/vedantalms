import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { user, get, post, patch } = vi.hoisted(() => ({
  user: { current: null as null | { _id: string; role: string; firstName: string } },
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: user.current, loading: false }) }));
vi.mock('@/services/api', () => ({ default: { get, post, patch, put: vi.fn(), delete: vi.fn() }, getImageUrl: (u: string) => u }));

import { HelpCenter } from '@/pages/help/HelpCenter';
import { rememberPage } from '@/pages/help/cameFrom';
import { browserName } from '@/pages/help/desk/StaffPanel';
import { homePathForRole, isAccountantAllowedPath, isParentAllowedPath, isPlatformAdminAllowedPath } from '@/utils/loginRedirect';

const reply = (data: unknown) => Promise.resolve({ data: { success: true, data } });
const as = (role: string | null) => {
  user.current = role ? { _id: 'u1', role, firstName: 'Asha' } : null;
};
const open = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/help/*" element={<HelpCenter />} />
        <Route path="/login" element={<p>Sign-in page</p>} />
        <Route path="/unauthorized" element={<p>Not allowed</p>} />
      </Routes>
    </MemoryRouter>
    </QueryClientProvider>
  );

const settings = { schoolName: 'Greenfield School', goesTo: 'school', canAnswer: false, contactName: 'School office', email: '', phone: '+91 22 5550 0100', hours: '', note: '', links: [] };
const detail = (over: object = {}) => ({
  id: 'r1', number: 1001, subject: 'Cannot upload', topic: 'files', impact: 'blocked', status: 'open', level: 'school', viewer: 'requester',
  version: 1, createdAt: '2026-12-01T10:00:00Z', lastActivityAt: '2026-12-01T10:00:00Z', escalatedAt: null, solvedAt: null,
  school: { name: 'Greenfield School', code: 'GF' },
  messages: [{ id: 'm1', from: 'requester', authorName: 'Asha Rao', body: 'It stops.', internal: false, createdAt: '2026-12-01T10:00:00Z', files: [] }],
  ...over,
});

let answers: Record<string, () => Promise<unknown>>;
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  answers = {
    '/support/status': () => reply({ checkedAt: '2026-12-01T10:00:00Z', services: { app: true, database: true }, current: [], past: [] }),
    '/support/settings': () => reply(settings),
    '/support/requests': () => reply({ page: 1, pages: 1, total: 0, all: 0, requests: [] }),
    '/support/requests/r1': () => reply(detail()),
  };
  get.mockImplementation((url: string) => (answers[url] ? answers[url]() : reply([])));
  post.mockImplementation(() => reply({ version: 1, others: [] }));
  as(null);
});

describe('help center', () => {
  it('shows a parent the parent guides and how to reach the school', async () => {
    as('parent');
    open('/help');
    expect(screen.getByRole('link', { name: 'See fees and print a receipt' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create a quiz' })).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: '+91 22 5550 0100' })).toHaveAttribute('href', 'tel:+912255500100');
    expect(screen.queryByRole('link', { name: 'Help desk' })).not.toBeInTheDocument();
  });

  it('searches while typing and offers support when nothing matches', () => {
    open('/help');
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'forgot pasword' } });
    expect(within(screen.getByRole('search')).getAllByRole('link')[0]).toHaveTextContent('Reset a forgotten password');
    fireEvent.change(box, { target: { value: 'zzqx' } });
    expect(screen.getByText(/No guide matches/)).toBeInTheDocument();
  });

  it('keeps requests and the desk behind sign-in and roles', () => {
    const first = open('/help/requests');
    expect(screen.getByText('Sign-in page')).toBeInTheDocument();
    first.unmount();
    as('student');
    open('/help/desk');
    expect(screen.getByText('Not allowed')).toBeInTheDocument();
  });

  it('points at the first missing answer and does not send', () => {
    as('student');
    open('/help/contact');
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByLabelText('What is it about?')).toHaveFocus();
    expect(screen.getByText('Tell us what happened.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('sends files as a form with the page the person came from', async () => {
    as('student');
    rememberPage('/courses/c1/assignments');
    rememberPage('/help');
    post.mockImplementation(() => reply(detail()));
    const { container } = open('/help/contact');
    fireEvent.change(screen.getByLabelText('What is it about?'), { target: { value: 'files' } });
    fireEvent.change(screen.getByLabelText('Short summary'), { target: { value: 'Cannot upload' } });
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: 'It stops.' } });
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['x'], 'shot.png', { type: 'image/png' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('1001')).toBeInTheDocument();
    const [url, body, config] = post.mock.calls[0];
    expect(url).toBe('/support/requests');
    expect((body as FormData).get('page')).toBe('/courses/c1/assignments');
    expect((body as FormData).getAll('files')).toHaveLength(1);
    expect(config.headers['Content-Type']).toBe('multipart/form-data');
  });

  it('keeps the text when sending fails', async () => {
    as('student');
    post.mockImplementation(() => Promise.reject({ response: { status: 500, data: {} } }));
    open('/help/contact');
    fireEvent.change(screen.getByLabelText('What is it about?'), { target: { value: 'other' } });
    fireEvent.change(screen.getByLabelText('Short summary'), { target: { value: 'Hello' } });
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: 'My words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your text is still here');
    expect(screen.getByLabelText('What happened?')).toHaveValue('My words');
  });

  it('gives a visitor a private link', async () => {
    post.mockImplementation(() => reply({ number: 1002, token: 'abc.def', level: 'platform', school: null }));
    open('/help/contact');
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Asha' } });
    fireEvent.change(screen.getByLabelText('Email address you can open'), { target: { value: 'asha@example.com' } });
    fireEvent.change(screen.getByLabelText('What is it about?'), { target: { value: 'sign-in' } });
    fireEvent.change(screen.getByLabelText('Short summary'), { target: { value: 'Locked' } });
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: 'Help' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByLabelText('Private link to your request')).toHaveValue(`${window.location.origin}/help/track#abc.def`);
  });

  it('opens a private link with the key in a header, not in the address', async () => {
    answers['/support/guest'] = () => reply(detail());
    open('/help/track#abc.def');
    expect(await screen.findByText('It stops.')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/support/guest', { headers: { 'X-Support-Token': 'abc.def' } });
  });

  it('lets staff write an internal note without changing the status', async () => {
    as('registrar');
    const forStaff = detail({ viewer: 'school', requester: { name: 'Asha Rao', email: 'a@example.com', role: 'Student', signedIn: true }, assignee: null, context: {}, priority: 'normal', tags: [], history: [] });
    answers['/support/requests/r1'] = () => reply(forStaff);
    post.mockImplementation((url: string) => reply(url.endsWith('/pulse') ? { version: 1, others: [] } : forStaff));
    open('/help/desk/r1');
    fireEvent.click(await screen.findByRole('button', { name: 'Internal note' }));
    fireEvent.change(screen.getByLabelText('Internal note'), { target: { value: 'Checked' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/support/requests/r1/messages', { body: 'Checked', internal: true }));
  });

  it('puts the help desk first and the guides last in the menu', () => {
    const menu = () => within(screen.getByRole('navigation', { name: 'Help' })).getAllByRole('link').map((l) => l.lastElementChild?.textContent);
    as('registrar');
    const staff = open('/help');
    expect(menu()).toEqual(['Help desk', 'Contact support', 'Your requests', 'Service status', 'Guides']);
    staff.unmount();
    as(null);
    open('/help');
    expect(menu()).toEqual(['Contact support', 'Service status', 'Guides']);
  });

  it.each([
    ['student', false],
    ['teacher', false],
    ['registrar', false],
    ['parent', true],
    ['accountant', true],
  ])('for a %s, shows a way back only where there is no bar at the bottom', (role, shown) => {
    as(role);
    open('/help');
    expect(Boolean(screen.queryByRole('link', { name: /Back to MySl8te/ }))).toBe(shown);
  });

  it('says when the service cannot be reached', async () => {
    answers['/support/status'] = () => Promise.reject(new Error('Network Error'));
    open('/help/status');
    expect(await screen.findByText('We could not reach MySl8te')).toBeInTheDocument();
  });

  it('is open to roles that are otherwise kept to their own pages', () => {
    for (const allowed of [isParentAllowedPath, isAccountantAllowedPath, isPlatformAdminAllowedPath]) {
      expect(allowed('/help')).toBe(true);
      expect(allowed('/help/articles/see-fees')).toBe(true);
      expect(allowed('/helpdesk')).toBe(false);
    }
    expect(homePathForRole('parent')).toBe('/parent');
  });

  it('names browsers in plain words', () => {
    expect(browserName('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge 131 on Windows');
    expect(browserName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile Safari/604.1')).toBe('Safari 17 on iPhone or iPad');
  });
});
