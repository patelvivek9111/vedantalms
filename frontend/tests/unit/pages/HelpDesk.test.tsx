import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { user, api } = vi.hoisted(() => ({
  user: { current: { _id: 'u1', role: 'admin', firstName: 'Asha' } },
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: user.current, loading: false }) }));
vi.mock('@/services/api', () => ({ default: api, getImageUrl: (u: string) => u }));

import { HelpCenter } from '@/pages/help/HelpCenter';
import { bucketTimes, dueIn, duration, periodRange } from '@/pages/help/desk/deskTime';
import { fillReply } from '@/pages/help/desk/fillReply';
import type { RequestDetail } from '@/pages/help/helpApi';

const reply = (data: unknown) => Promise.resolve({ data: { success: true, data } });
const open = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/help/*" element={<HelpCenter />} />
      </Routes>
    </MemoryRouter>
    </QueryClientProvider>
  );

const staff = [{ id: 'u1', name: 'Asha Nair' }, { id: 'u2', name: 'Ravi Iyer' }];
const row = (over: object = {}) => ({
  id: 'r1', number: 1001, subject: 'Cannot upload', topic: 'files', impact: 'blocked', status: 'open', level: 'school',
  createdAt: '2026-12-01T10:00:00Z', lastActivityAt: '2026-12-01T10:00:00Z', priority: 'high', tags: ['exam'],
  dueAt: '2026-12-01T12:00:00Z', solvedAt: null, from: 'Meera Shah', role: 'Parent', assignee: null, school: null, ...over,
});
const list = { view: 'open', sort: 'due', page: 1, pages: 1, total: 2, counts: { open: 2, late: 2, unassigned: 1 }, requests: [row(), row({ id: 'r2', number: 1002, subject: 'Wrong grade', assignee: 'Ravi Iyer' })] };
const detail = (over: object = {}) => ({
  ...row(), viewer: 'school', version: 1, escalatedAt: null, school: { name: 'Greenfield School', code: 'GF' }, history: [], context: {}, assignee: null,
  requester: { name: 'Meera Shah', email: 'm@example.com', role: 'Parent', signedIn: true }, others: { total: 0, recent: [] },
  messages: [{ id: 'm1', from: 'requester', authorName: 'Meera Shah', body: 'It stops.', internal: false, createdAt: '2026-12-01T10:00:00Z', files: [] }], ...over,
});
const config = {
  canEdit: true, saved: true, timezone: 'Asia/Kolkata', allDay: false, days: Array.from({ length: 7 }, (_, d) => ({ open: d > 0 && d < 6, from: '09:00', to: '17:00' })), holidays: [],
  targets: { urgent: 120, high: 240, normal: 480, low: 960 }, showTarget: false, lateReminders: true, shareEvenly: false, topicOwners: [], autoSolveDays: 14, alertEmail: '', staff,
};
const totals = { asked: 4, solved: 2, firstReplyMinutes: 95, onTime: 75, solveMinutes: 300, rated: 2, good: 1 };

let answers: Record<string, unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  user.current = { _id: 'u1', role: 'admin', firstName: 'Asha' };
  answers = {
    '/support/settings': { schoolName: 'Greenfield School', goesTo: 'school', canAnswer: true, contactName: '', email: '', phone: '', hours: '', note: '', links: [] },
    '/support/desk': list,
    '/support/desk/choices': { staff, tags: ['exam'], schools: [] },
    '/support/desk/config': config,
    '/support/desk/saved-replies': [{ id: 's1', title: 'Link sent', body: 'Hello {name}, see {number}. {other}', uses: 3 }],
    '/support/desk/waiting': { open: 2 },
    '/support/desk/people': [{ id: 'p1', name: 'Priya Sharma', email: 'p@example.com', role: 'Student' }],
    '/support/desk/report': { open: 2, late: 1, totals, before: { ...totals, asked: 1 }, askedAt: [Date.now()], solvedAt: [], topics: [{ topic: 'fees', n: 4 }], people: null, schools: null },
    '/support/requests/r1': detail(),
    '/support/requests/r1/staff': staff,
  };
  api.get.mockImplementation((url: string) => reply(answers[url] ?? []));
  api.post.mockImplementation((url: string) => reply(url.endsWith('/pulse') ? { version: 1, others: [{ name: 'Ravi Iyer', typing: true }] } : detail()));
  api.patch.mockImplementation(() => reply(detail()));
  api.put.mockImplementation(() => reply(config));
  api.delete.mockImplementation(() => reply({}));
});

describe('request list', () => {
  it('shows what is late, how pressing it is and who has it', async () => {
    open('/help/desk');
    const first = await screen.findByRole('link', { name: /Cannot upload/ });
    expect(first).toHaveTextContent('High');
    expect(first).toHaveTextContent('Nobody yet');
    expect(first).toHaveTextContent(/Late by/);
    expect(first).toHaveAttribute('href', '/help/desk/r1');
  });

  it('says in the menu how many are waiting', async () => {
    open('/help/desk');
    expect(await screen.findByRole('link', { name: /Help desk.*2 requests waiting/ })).toHaveAttribute('href', '/help/desk');
  });

  it('changes several requests only when Apply is pressed', async () => {
    open('/help/desk');
    await screen.findByRole('link', { name: /Cannot upload/ });
    for (const box of screen.getAllByRole('checkbox', { name: /100[12]/ })) fireEvent.click(box);
    fireEvent.change(screen.getByDisplayValue('Keep priority'), { target: { value: 'low' } });
    expect(api.post).not.toHaveBeenCalledWith('/support/desk/bulk', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/support/desk/bulk', { ids: ['r1', 'r2'], change: { priority: 'low' } }));
  });
});

describe('answering', () => {
  it('warns when a colleague is writing, and fills in a saved reply', async () => {
    open('/help/desk/r1');
    expect(await screen.findByText('Ravi Iyer is writing here now.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use a saved reply' }));
    fireEvent.click(await screen.findByRole('button', { name: /Link sent/ }));
    expect(screen.getByLabelText('Reply to Meera Shah')).toHaveValue('Hello Meera, see 1001. {other}');
  });
});

describe('writing down a request', () => {
  it('asks for the person first, then saves and opens it', async () => {
    open('/help/desk/new');
    fireEvent.click(await screen.findByRole('button', { name: 'Save request' }));
    expect(screen.getByText('Choose the person who needs help.')).toBeInTheDocument();
    expect(screen.getByLabelText('Who needs help?')).toHaveFocus();
    fireEvent.change(screen.getByLabelText('Who needs help?'), { target: { value: 'priya' } });
    fireEvent.click(await screen.findByRole('button', { name: /Priya Sharma/ }));
    fireEvent.change(screen.getByLabelText('What is it about?'), { target: { value: 'grades' } });
    fireEvent.change(screen.getByLabelText('Short summary'), { target: { value: 'Grade' } });
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: 'Called us' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save request' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/support/desk/requests', { personId: 'p1', topic: 'grades', impact: 'question', subject: 'Grade', message: 'Called us' })
    );
    expect(await screen.findByRole('heading', { name: 'Cannot upload' })).toBeInTheDocument();
  });
});

describe('saved replies', () => {
  it('asks again before deleting', async () => {
    open('/help/desk?area=saved');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Link sent' }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/support/desk/saved-replies/s1'));
  });
});

describe('hours and rules', () => {
  it('saves opening hours and who answers a topic', async () => {
    open('/help/desk?area=settings');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Saturday' }));
    fireEvent.change(screen.getByLabelText('Fees or receipts'), { target: { value: 'u2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const sent = api.put.mock.calls[0][1];
    expect(sent.days[6].open).toBe(true);
    expect(sent.topicOwners).toEqual([{ topic: 'fees', userId: 'u2' }]);
  });

  it('is read-only for office staff', async () => {
    answers['/support/desk/config'] = { ...config, canEdit: false };
    open('/help/desk?area=settings');
    expect(await screen.findByLabelText('Time zone')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
  });
});

describe('reports', () => {
  it('shows the numbers beside the period before, and the chart as a table', async () => {
    open('/help/desk?area=reports');
    const asked = (await screen.findByText('Asked for help')).parentElement!;
    expect(asked).toHaveTextContent('4');
    expect(asked).toHaveTextContent('1 before');
    expect(screen.getByText('1 h 35 min')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(31);
  });
});

describe('times and words', () => {
  it('says how late or how soon', () => {
    const now = new Date(2026, 11, 28, 10, 0).getTime();
    const at = (minutes: number) => dueIn(new Date(now + minutes * 60_000).toISOString(), now);
    expect(at(-180)).toEqual({ text: 'Late by 3 h', tone: 'late' });
    expect(at(40)).toEqual({ text: 'Due in 40 min', tone: 'soon' });
    expect(at(120)?.tone).toBe('later');
    expect(dueIn(null)).toBeNull();
    expect([duration(null), duration(45), duration(200), duration(3600)]).toEqual(['None yet', '45 min', '3 h 20 min', '60 h']);
  });

  it('groups by day in the reader’s time zone, and by week for long periods', () => {
    const now = new Date(2026, 11, 28, 10, 0);
    const month = periodRange('last-month', now);
    expect([month.from.getMonth(), month.to.getMonth(), month.to.getDate()]).toEqual([10, 11, 1]);
    const { from, to } = periodRange('7', now);
    const days = bucketTimes([[now.getTime(), from.getTime()], []], from, to);
    expect(days.map((d) => d.counts[0])).toEqual([1, 0, 0, 0, 0, 0, 1]);
    const long = periodRange('90', now);
    expect(bucketTimes([[now.getTime()]], long.from, long.to)).toHaveLength(13);
  });

  it('leaves unknown words in a saved reply as they are', () => {
    expect(fillReply('{name} {number} {school} {me} {x}', detail() as unknown as RequestDetail, 'Asha')).toBe('Meera 1001 Greenfield School Asha {x}');
  });
});
