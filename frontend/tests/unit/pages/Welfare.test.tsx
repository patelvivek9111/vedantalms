import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'parent' }, logout: vi.fn() }) }));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));

import axios from 'axios';
import { registrarGet, registrarPatch, registrarPost } from '@/pages/registrar/registrarApi';
import { Welfare } from '@/pages/welfare/Welfare';
import { ConductTab } from '@/pages/parent/ParentHome';
import type { Access, Incident } from '@/pages/registrar/welfareApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;
const axGet = (axios as unknown as { get: ReturnType<typeof vi.fn> }).get;
const axPut = (axios as unknown as { put: ReturnType<typeof vi.fn> }).put;

const asha = { _id: 's1', firstName: 'Asha', lastName: 'Rao', admissionNumber: 'S-1', classLevel: '9', section: 'A' };
const incident = (over: Partial<Incident> = {}): Incident => ({
  _id: 'i1', kind: 'concern', studentIds: ['s1'], students: [asha], date: '2026-12-10T00:00:00Z', category: 'fighting', severity: 'major', place: 'Canteen', description: 'Pushed a classmate',
  action: 'none', suspensionDays: 0, status: 'open', shareWithParent: false, reportedBy: 'u1', reportedByName: 'Ravi T', ...over,
});

function routes(access: Access, extra: Record<string, unknown> = {}) {
  get.mockImplementation(async (path: string) => {
    if (path in extra) return { data: extra[path] };
    if (path === '/api/sis/welfare/me') return { data: access };
    if (path === '/api/sis/welfare/students') return { data: [asha] };
    if (path === '/api/sis/welfare/classes') return { data: [{ _id: 'c9a', label: '9-A', academicYear: '2026-27' }] };
    if (path === '/api/sis/welfare/classes/c9a/students') return { data: [asha] };
    if (path === '/api/sis/welfare/incidents') return { data: [incident()] };
    return { data: [] };
  });
}

const teacher: Access = { office: false, admin: false, counsellor: false, nurse: false };
const office: Access = { office: true, admin: false, counsellor: false, nurse: true };
const admin: Access = { office: true, admin: true, counsellor: false, nurse: true };

beforeEach(() => vi.clearAllMocks());

describe('Conduct', () => {
  it('lets a teacher report an incident about chosen students, without the Office decision controls', async () => {
    routes(teacher);
    post.mockResolvedValue({ data: incident() });
    render(<Welfare standalone />);
    expect(await screen.findByText('Pushed a classmate')).toBeTruthy();
    expect(screen.getByText(/^10 Dec 2026, by Ravi T/)).toBeTruthy();
    expect(screen.queryByLabelText('Action for i1')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Counselling' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Sick room' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Report or praise' }));
    fireEvent.click(await screen.findByRole('button', { name: /Choose a student/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Asha Rao/ }));
    fireEvent.change(screen.getByLabelText('What happened'), { target: { value: 'bullying' } });
    fireEvent.change(screen.getByLabelText('Details *'), { target: { value: 'Name-calling in class' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/welfare/incidents', expect.objectContaining({ kind: 'concern', category: 'bullying', description: 'Name-calling in class', studentIds: ['s1'] })));
    expect(await screen.findByText('Incident reported.')).toBeTruthy();
  });

  it('opens the whole report with its files, and sends files with a new one', async () => {
    const files = [{ fileAssetId: 'f1', name: 'letter.docx', size: 2048, mimeType: 'application/msword' }];
    routes(teacher, { '/api/sis/welfare/incidents': [incident({ attachments: files })] });
    post.mockResolvedValue({ data: incident() });
    render(<Welfare standalone />);
    expect(await screen.findByText('1 file')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Asha Rao, 9-A' }));
    const report = screen.getByRole('dialog');
    expect(within(report).getByText('Pushed a classmate')).toBeTruthy();
    axGet.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(within(report).getByRole('button', { name: /letter\.docx/ }));
    expect(await within(report).findByText(/Could not open letter\.docx/)).toBeTruthy();
    expect(axGet).toHaveBeenCalledWith('/api/sis/welfare/incidents/i1/files/f1', expect.objectContaining({ responseType: 'blob' }));
    fireEvent.click(within(report).getByRole('button', { name: 'Close modal' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Report or praise' }));
    fireEvent.click(await screen.findByRole('button', { name: /Choose a student/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Asha Rao/ }));
    fireEvent.change(screen.getByLabelText('Details *'), { target: { value: 'See photo' } });
    const photo = new File(['x'], 'photo.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Attach files', { selector: 'input' }), { target: { files: [photo, new File(['x'], 'virus.exe')] } });
    expect(screen.getByText('photo.png')).toBeTruthy();
    expect(screen.queryByText('virus.exe')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const sent = post.mock.calls[0][1] as FormData;
    expect(JSON.parse(sent.get('report') as string)).toMatchObject({ description: 'See photo', studentIds: ['s1'] });
    expect((sent.getAll('files') as File[]).map((f) => f.name)).toEqual(['photo.png']);
  });

  it('files merits apart from open concerns and shows teachers who to check on', async () => {
    const merit = incident({ _id: 'i2', kind: 'merit', category: 'helping', description: 'Helped a classmate' });
    routes(teacher, {
      '/api/sis/welfare/incidents': [incident(), merit],
      '/api/sis/welfare/early-warning': { windowDays: 30, rows: [{ student: asha, classGroupId: 'c1', attendancePercent: 60, level: 'high', score: 9, flags: [{ code: 'attendance', level: 'high', text: 'Attendance 60%' }] }] },
    });
    render(<Welfare standalone />);
    expect(await screen.findByText('Helped a classmate')).toBeTruthy();
    expect(within(screen.getByLabelText('Students to check on')).getByText('Attendance 60%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Open concerns/ }));
    expect(screen.queryByText('Helped a classmate')).toBeNull();
    expect(screen.getByText('Pushed a classmate')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Merits/ }));
    expect(screen.queryByText('Pushed a classmate')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search conduct records'), { target: { value: '10-B' } });
    expect(screen.getByText('No records match')).toBeTruthy();
  });

  it('lets the Office decide and close, and offers suspension only to the admin', async () => {
    const serious = { '/api/sis/welfare/incidents': [incident({ severity: 'serious', shareWithParent: true, parents: [{ studentId: 's1', state: 'no_account', at: null }] })] };
    routes(office, serious);
    patch.mockResolvedValue({ data: incident() });
    const { unmount } = render(<Welfare />);
    const action = await screen.findByLabelText('Action for i1');
    expect(Array.from((action as HTMLSelectElement).options).map((o) => o.value)).not.toContain('suspension');
    fireEvent.change(action, { target: { value: 'parent_meeting' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/sis/welfare/incidents/i1', { action: 'parent_meeting', actionNote: '', status: 'resolved' }));
    expect(screen.queryByRole('button', { name: /Merits/ })).toBeNull();
    unmount();

    routes(admin, serious);
    render(<Welfare />);
    const a = await screen.findByLabelText('Action for i1');
    fireEvent.change(a, { target: { value: 'suspension' } });
    fireEvent.change(screen.getByLabelText('Suspension days'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/api/sis/welfare/incidents/i1', { action: 'suspension', actionNote: '', suspensionDays: 2 }));
  });
});

describe('Parent acknowledgement', () => {
  it('lets the reporter send an older report and close one with no parent account, without the Office', async () => {
    routes(teacher, { '/api/sis/welfare/incidents': [incident({ canShare: true }), incident({ _id: 'i2', shareWithParent: true, canClose: true, parents: [{ studentId: 's1', state: 'no_account', at: null }] })] });
    patch.mockResolvedValue({ data: incident() });
    render(<Welfare standalone />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send to parents' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/sis/welfare/incidents/i1', { shareWithParent: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Close concern' }));
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/api/sis/welfare/incidents/i2', { status: 'resolved' }));
  });

  it('keeps a serious concern open for the Office until the parent answers and an action is chosen', async () => {
    const serious = (state: 'waiting' | 'acknowledged') => incident({ severity: 'serious', shareWithParent: true, parents: [{ studentId: 's1', state, at: null }] });
    routes(office, { '/api/sis/welfare/incidents': [serious('waiting')] });
    const { unmount } = render(<Welfare />);
    expect(await screen.findByText('Waiting for parent')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Action for i1'), { target: { value: 'warning' } });
    expect((screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement).disabled).toBe(true);
    unmount();

    routes(office, { '/api/sis/welfare/incidents': [serious('acknowledged')] });
    render(<Welfare />);
    const action = await screen.findByLabelText('Action for i1');
    expect((screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(action, { target: { value: 'warning' } });
    expect((screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('lets only the admin close without the parent, once there is an action and a reason', async () => {
    const waiting = { '/api/sis/welfare/incidents': [incident({ severity: 'serious', shareWithParent: true, parents: [{ studentId: 's1', state: 'waiting', at: null }] })] };
    routes(office, waiting);
    const { unmount } = render(<Welfare />);
    await screen.findByLabelText('Action for i1');
    expect(screen.queryByRole('button', { name: 'Close without parent' })).toBeNull();
    unmount();

    routes(admin, waiting);
    patch.mockResolvedValue({ data: incident() });
    render(<Welfare />);
    fireEvent.click(await screen.findByRole('button', { name: 'Close without parent' }));
    const close = screen.getByRole('button', { name: 'Close concern' }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText('Reason for closing without the parent'), { target: { value: 'No answer to calls' } });
    expect(close.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Action for i1'), { target: { value: 'warning' } });
    fireEvent.click(close);
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/sis/welfare/incidents/i1', { action: 'warning', actionNote: '', status: 'resolved', closeReason: 'No answer to calls' }));
  });

  it('lets a parent acknowledge a report once', async () => {
    get.mockResolvedValue({
      data: { incidents: [{ _id: 'i2', kind: 'concern', date: '2026-12-02T00:00:00Z', category: 'late', severity: 'minor', description: 'Late', action: 'none', suspensionDays: 0, status: 'open', acknowledgedAt: null }], visits: [] },
    });
    post.mockResolvedValue({ data: { _id: 'i2', status: 'resolved', acknowledgedAt: '2026-12-03T10:00:00Z' } });
    const onAcknowledged = vi.fn();
    render(<ConductTab id="s1" onAcknowledged={onAcknowledged} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Late' }));
    fireEvent.click(screen.getByRole('button', { name: 'I have read this' }));
    expect(await within(screen.getByRole('dialog')).findByText(/Acknowledged on 3 Dec 2026/)).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/api/parent/children/s1/conduct/i2/acknowledge');
    expect(onAcknowledged).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'I have read this' })).toBeNull();
  });
});

describe('Early warning', () => {
  it('lists flagged students with the reasons', async () => {
    routes(teacher, {
      '/api/sis/welfare/early-warning': { windowDays: 30, rows: [{ student: asha, classGroupId: 'c1', attendancePercent: 60, level: 'high', score: 9, flags: [{ code: 'attendance', level: 'high', text: 'Attendance 60% in the last 30 days' }, { code: 'marks', level: 'watch', text: 'Below 33% in Mathematics' }] }] },
    });
    render(<Welfare standalone />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Early warning' }));
    expect(await screen.findByText('Needs attention')).toBeTruthy();
    expect(screen.getByText('Attendance 60% in the last 30 days')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Class or name'), { target: { value: '10-B' } });
    expect(screen.getByText('No students flagged.')).toBeTruthy();
  });
});

describe('Counselling', () => {
  const notes = [
    { _id: 'n1', studentId: 's1', counsellorId: 'c1', counsellorName: 'Priya T', date: '2026-12-01T00:00:00Z', kind: 'session', concern: 'family', safeguarding: false, shareWithAdmin: false, nextDate: null, readable: false, notes: null, plan: null, referredTo: null },
    { _id: 'n2', studentId: 's1', counsellorId: 'c1', counsellorName: 'Priya T', date: '2026-12-02T00:00:00Z', kind: 'session', concern: 'safety', safeguarding: true, shareWithAdmin: false, nextDate: null, readable: true, notes: 'Disclosed a worry', plan: '', referredTo: '' },
  ];
  it('shows the admin only that private sessions took place', async () => {
    routes(admin, { '/api/sis/welfare/counselling': { access: 'admin', followUps: [], students: [] }, '/api/sis/welfare/students/s1/counselling': { student: asha, access: 'admin', notes } });
    render(<Welfare />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Counselling' }));
    fireEvent.click(await screen.findByRole('button', { name: /Choose a student/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Asha Rao/ }));
    expect(await screen.findByText('Private to the counsellor.')).toBeTruthy();
    expect(screen.getByText('Disclosed a worry')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New note' })).toBeNull();
  });

  it('lets a counsellor write a note and see follow-ups', async () => {
    routes({ ...teacher, counsellor: true }, {
      '/api/sis/welfare/counselling': { access: 'counsellor', followUps: [{ student: asha, nextDate: '2026-12-18T00:00:00Z', concern: 'family' }], students: [] },
      '/api/sis/welfare/students/s1/counselling': { student: asha, access: 'counsellor', notes: [] },
    });
    post.mockResolvedValue({ data: notes[0] });
    render(<Welfare standalone />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Counselling' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Asha Rao' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New note' }));
    fireEvent.change(screen.getByLabelText('Notes *'), { target: { value: 'Low mood this week' } });
    fireEvent.click(screen.getByLabelText(/Safeguarding concern/));
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/welfare/students/s1/counselling', expect.objectContaining({ notes: 'Low mood this week', safeguarding: true, nextDate: null })));
  });
});

describe('Sick room', () => {
  it('shows allergies and parents’ phones, and always tells parents when a child is sent home', async () => {
    routes(office, {
      '/api/sis/welfare/students/s1/health': { student: { ...asha, bloodGroup: 'B+', medical: { allergies: 'Peanuts' } }, guardians: [{ name: 'Meena', relationship: 'mother', phone: '9800000000' }], recent: [] },
    });
    post.mockResolvedValue({ data: { _id: 'v1', parentNotifiedAt: '2026-12-15T00:00:00Z' } });
    render(<Welfare />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Sick room' }));
    fireEvent.click(await screen.findByRole('button', { name: /Choose a student/ }));
    fireEvent.click(await screen.findByRole('option', { name: /Asha Rao/ }));
    expect(await screen.findByText('Allergies: Peanuts')).toBeTruthy();
    expect(screen.getByRole('link', { name: '9800000000' }).getAttribute('href')).toBe('tel:9800000000');
    fireEvent.change(screen.getByLabelText('Complaint *'), { target: { value: 'Fever' } });
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'sent_home' } });
    const tell = screen.getByLabelText('Tell parents in the app') as HTMLInputElement;
    expect(tell.checked).toBe(true);
    expect(tell.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save visit' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/welfare/health', expect.objectContaining({ studentId: 's1', complaint: 'Fever', outcome: 'sent_home' })));
    expect(await screen.findByText('Visit saved. Parents have been told in the app.')).toBeTruthy();
  });
});

describe('Counsellors and nurses', () => {
  it('lets the admin choose counsellors and nurses', async () => {
    routes(admin, { '/api/sis/welfare/staff': { counsellorIds: [], nurseIds: [], staff: [{ _id: 'u1', name: 'Priya T', email: 'p@x.in', role: 'teacher' }] } });
    axPut.mockResolvedValue({ data: { data: { counsellorIds: ['u1'], nurseIds: [], staff: [{ _id: 'u1', name: 'Priya T', email: 'p@x.in', role: 'teacher' }] } } });
    render(<Welfare />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Staff duties' }));
    fireEvent.click(await screen.findByLabelText('Counsellor: Priya T'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(axPut).toHaveBeenCalledWith('/api/sis/welfare/staff', { counsellorIds: ['u1'], nurseIds: [], librarianIds: [], wardenIds: [] }, { headers: {} }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });
});

describe('Parent: conduct and health', () => {
  it('shows shared notes, merits and sick-room visits', async () => {
    get.mockResolvedValue({
      data: {
        incidents: [
          { _id: 'i1', kind: 'merit', date: '2026-12-01T00:00:00Z', category: 'helping', severity: 'minor', description: 'Helped a new student', action: 'none', suspensionDays: 0, status: 'resolved' },
          { _id: 'i2', kind: 'concern', date: '2026-12-02T00:00:00Z', category: 'late', severity: 'minor', description: 'Late three times', action: 'parent_called', suspensionDays: 0, status: 'resolved' },
        ],
        visits: [{ _id: 'v1', at: '2026-12-03T05:00:00Z', complaint: 'Fever', outcome: 'sent_home', temperatureC: 38.5 }],
      },
    });
    render(<ConductTab id="s1" />);
    expect(await screen.findByText('Well done')).toBeTruthy();
    expect(screen.getByText(/School action: Parent called/)).toBeTruthy();
    expect(screen.getByText(/Fever · 38.5°C · Sent home/)).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/api/parent/children/s1/conduct');
  });
});
