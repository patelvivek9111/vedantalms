import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin' }, logout: vi.fn() }) }));

import { registrarGet, registrarPatch, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarRecordsImport } from '@/pages/registrar/RegistrarRecordsImport';
import { OpeningDues } from '@/pages/fees/OpeningDues';
import { Webhooks } from '@/pages/registrar/Webhooks';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => vi.clearAllMocks());

const pick = async (label: string, text: string, name = 'x.csv') => {
  fireEvent.change(screen.getByLabelText(label), { target: { files: [new File([text], name, { type: 'text/csv' })] } });
};

describe('Student import from another system', () => {
  it('sends the source, shows left-out columns and maps one', async () => {
    post
      .mockResolvedValueOnce({ data: { dryRun: true, columns: { understood: ['adm_no'], leftOut: ['bus_stop'] }, summary: { rows: 1, create: 1, update: 0, errors: 0, guardians: 0 }, rows: [] } })
      .mockResolvedValueOnce({ data: { dryRun: true, columns: { understood: ['adm_no', 'bus_stop'], leftOut: [] }, summary: { rows: 1, create: 1, update: 0, errors: 0, guardians: 0 }, rows: [] } });
    render(<RegistrarRecordsImport onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Coming from'), { target: { value: 'entab' } });
    await pick('Spreadsheet file', 'Adm No,Bus Stop\nE-1,MG Road\n');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Check file' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Check file' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ source: 'entab', dryRun: true });
    fireEvent.change(await screen.findByLabelText('bus_stop'), { target: { value: 'house' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check file' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1].mapping).toEqual({ house: 'bus_stop' });
  });
});

describe('Opening dues', () => {
  it('checks then adds bills from the old system', async () => {
    post
      .mockResolvedValueOnce({ data: { dryRun: true, summary: { rows: 2, create: 1, skip: 0, errors: 1, total: 1250050 }, rows: [{ line: 3, admissionNumber: 'S-9', name: '', amount: 0, label: '', action: 'error', errors: ['No student with admission number S-9'] }] } })
      .mockResolvedValueOnce({ data: { dryRun: false, summary: { rows: 2, create: 1, skip: 0, errors: 1, total: 1250050 }, rows: [] } });
    render(<OpeningDues />);
    await pick('Dues file', 'admission_number,amount_due\nS-1,12500.50\nS-9,1\n');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Check file' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Check file' }));
    expect(await screen.findByText(/No student with admission number S-9/)).toBeTruthy();
    expect(document.body.textContent).toContain('1 bills for ₹12,500.5');
    fireEvent.click(screen.getByRole('button', { name: 'Add the bills' }));
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/fees/opening-dues/import', expect.objectContaining({ dryRun: false })));
    expect(await screen.findByText(/Done:/)).toBeTruthy();
  });
});

describe('Webhooks', () => {
  it('adds a webhook, shows the secret once, and switches one off', async () => {
    get.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.endsWith('/events')
          ? [
              { key: 'fee.payment_received', label: 'A fee payment is recorded' },
              { key: 'student.created', label: 'A student is added' },
            ]
          : [{ _id: 'w1', url: 'https://tally.example.com/h', description: '', events: ['student.created'], active: true, consecutiveFailures: 0, disabledReason: '', lastDeliveryAt: null, lastStatus: null }],
      })
    );
    post.mockResolvedValue({ data: { _id: 'w2', url: 'https://acc.example.com/h', secret: 'whsec_abc', events: [], active: true } });
    patch.mockResolvedValue({ data: {} });
    render(<Webhooks />);
    expect(await screen.findByText('https://tally.example.com/h')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New webhook' }));
    fireEvent.change(screen.getByLabelText('Address (https://)'), { target: { value: 'https://acc.example.com/h' } });
    fireEvent.click(await screen.findByLabelText('A fee payment is recorded'));
    fireEvent.click(screen.getByRole('button', { name: 'Add webhook' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/webhooks', { url: 'https://acc.example.com/h', description: '', events: ['fee.payment_received'] }));
    expect(await screen.findByText('whsec_abc')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/sis/webhooks/w1', { active: false }));
  });
});

describe('OneRoster download', () => {
  it('asks for guardians and contact details only when ticked', async () => {
    const axios = (await import('axios')).default as unknown as { get: ReturnType<typeof vi.fn> };
    axios.get.mockResolvedValue({ data: new Blob(['zip']) });
    const url = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: url, revokeObjectURL: vi.fn() });
    const { OneRosterExport } = await import('@/pages/registrar/Webhooks');
    render(<OneRosterExport />);
    fireEvent.click(screen.getByLabelText('Include parents and guardians'));
    fireEvent.click(screen.getByRole('button', { name: 'Download OneRoster file' }));
    await waitFor(() => expect(axios.get).toHaveBeenCalled());
    expect(axios.get.mock.calls[0][0]).toBe('/api/sis/oneroster.zip?guardians=1&contact=0');
  });
});
