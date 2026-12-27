import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import api from '@/services/api';
import Inbox from '@/pages/Inbox';
import { buildForwardBody } from '@/components/inbox/inboxUtils';

const user = { _id: 'me', firstName: 'Asha', lastName: 'Patel', role: 'teacher' };

vi.mock('@/services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const notice = {
  _id: 'n1',
  title: 'Sports day',
  body: 'Wear house colours on Friday.',
  category: 'event',
  sentAt: '2026-01-06T10:00:00Z',
  readAt: null,
};
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user, token: 't' }) }));
vi.mock('@/hooks/useMobileLayout', () => ({ useMobileLayout: () => false }));
vi.mock('@/hooks/useBottomNavSwipe', () => ({ useBottomNavSwipe: () => ({ enabled: false }) }));
vi.mock('@/hooks/inbox/useInboxRealtime', () => ({ useInboxRealtime: () => undefined }));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));

const conversation = (id: string, firstName: string, subject: string) => ({
  _id: id,
  subject,
  course: 'c2',
  unreadCount: 0,
  hasSentMessage: true,
  hasReceivedMessage: true,
  participants: [
    { ...user, folder: 'inbox', starred: false },
    { _id: `${id}-p`, firstName, lastName: 'Lee' },
  ],
  lastMessage: { body: 'Hello', createdAt: '2026-01-05T10:00:00Z', senderId: `${id}-p` },
});

let failList = false;

beforeEach(() => {
  localStorage.setItem('lms:e2e:plain-editor', '1');
  failList = false;
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/courses') {
      return { data: { data: [{ _id: 'c1', title: 'History' }, { _id: 'c2', title: 'Math' }] } } as any;
    }
    if (url === '/sis/circulars/inbox') {
      return { data: { data: [notice] } } as any;
    }
    if (url === '/inbox/conversations') {
      if (failList) throw new Error('offline');
      return { data: [conversation('a', 'Maya', 'Lab report'), conversation('b', 'Daniel', 'Absence')] } as any;
    }
    if (url.endsWith('/students')) {
      return { data: [{ _id: 's1', firstName: 'Priya', lastName: 'Raman' }, { _id: 's2', firstName: 'Omar', lastName: 'Farouk' }] } as any;
    }
    if (url.endsWith('/messages')) {
      return { data: { data: [{ _id: 'm1', body: '<p>Hello</p>', createdAt: '2026-01-05T10:00:00Z', senderId: { _id: 'x', firstName: 'Maya' } }] } } as any;
    }
    return { data: { data: [] } } as any;
  });
});

const renderInbox = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/inbox']}>
        <Inbox />
      </MemoryRouter>
    </QueryClientProvider>
  );

const open = async (name: RegExp) => {
  const list = screen.getByRole('region', { name: 'Conversation list' });
  fireEvent.click((await within(list).findByText(name)).closest('button')!);
};

describe('Inbox', () => {
  it('keeps a half-written reply with its own conversation', async () => {
    renderInbox();
    await open(/Maya Lee/);
    fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
    fireEvent.change(await screen.findByLabelText('Write a reply'), { target: { value: 'For Maya only' } });

    await open(/Daniel Lee/);
    fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
    expect(await screen.findByLabelText('Write a reply')).toHaveValue('');

    await open(/Maya Lee/);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue reply' }));
    expect(await screen.findByLabelText('Write a reply')).toHaveValue('For Maya only');
  });

  it('keeps a trailing space in the search box so a second word can be typed', async () => {
    renderInbox();
    await screen.findByText('Lab report');
    const box = screen.getByPlaceholderText('Search messages');
    fireEvent.change(box, { target: { value: 'lab ' } });
    await waitFor(() => expect(screen.queryByText('Absence')).not.toBeInTheDocument());
    expect(box).toHaveValue('lab ');
  });

  it('forwards from the course the conversation belongs to', async () => {
    renderInbox();
    await open(/Maya Lee/);
    const forward = await screen.findByRole('button', { name: 'Forward' });
    await waitFor(() => expect(forward).toBeEnabled());
    fireEvent.click(forward);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByLabelText('Course')).toHaveValue('c2'));
    expect(within(dialog).getByLabelText('Subject')).toHaveValue('Fwd: Lab report');
  });

  it('closes the people list after a pick, on Escape and on a click elsewhere', async () => {
    renderInbox();
    await screen.findByText('Lab report');
    fireEvent.click(screen.getByRole('button', { name: 'New message' }));
    const dialog = within(await screen.findByRole('dialog'));
    const students = dialog.getByRole('button', { name: 'Students' });

    fireEvent.click(students);
    fireEvent.click(await dialog.findByRole('button', { name: /Priya Raman/ }));
    expect(dialog.queryByText('Omar Farouk')).not.toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Remove Priya Raman' })).toBeInTheDocument();

    fireEvent.click(students);
    fireEvent.keyDown(await dialog.findByText('Omar Farouk'), { key: 'Escape' });
    expect(dialog.queryByText('Omar Farouk')).not.toBeInTheDocument();
    expect(dialog.getByLabelText('Subject')).toBeInTheDocument();

    fireEvent.click(students);
    await dialog.findByText('Omar Farouk');
    fireEvent.mouseDown(dialog.getByLabelText('Subject'));
    expect(dialog.queryByText('Omar Farouk')).not.toBeInTheDocument();
  });

  it('opens a school notice from the Notices folder and marks it read', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/inbox?folder=notices']}>
          <Inbox />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const list = await screen.findByRole('list', { name: 'Notices' });
    fireEvent.click(within(list).getByText('Sports day').closest('button')!);
    expect(await screen.findByRole('heading', { name: 'Sports day' })).toBeInTheDocument();
    expect(screen.getAllByText('Wear house colours on Friday.').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Reply' })).not.toBeInTheDocument();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/sis/circulars/n1/read'));
  });

  it('says so when the messages fail to load', async () => {
    failList = true;
    renderInbox();
    expect(await screen.findByText("Your messages didn't load")).toBeInTheDocument();
    failList = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Lab report')).toBeInTheDocument();
  });
});

describe('buildForwardBody', () => {
  it('keeps paragraphs apart', () => {
    const text = buildForwardBody([{ body: '<p>Hi Ms. Patel,</p><p>I am <b>done</b>.</p>' }], { subject: 'Lab' });
    expect(text).toContain('Hi Ms. Patel,\nI am done.');
  });
});
