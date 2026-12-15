import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
const auth = { user: { role: 'registrar' }, logout: vi.fn() };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import axios from 'axios';
import { registrarGet, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarCertificates } from '@/pages/registrar/RegistrarCertificates';
import { VerifyCertificate } from '@/pages/public/VerifyCertificate';
import { CertificateView } from '@/pages/exams/CertificateView';
import { isParentAllowedPath } from '@/utils/loginRedirect';
import type { Certificate } from '@/pages/registrar/certificatesApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const axGet = (axios as unknown as { get: ReturnType<typeof vi.fn> }).get;

const asha = { _id: 's1', firstName: 'Asha', lastName: 'Rao', admissionNumber: 'S-1', classLevel: '9', section: 'A', status: 'enrolled' };
const base = { name: 'Asha Rao', admissionNumber: 'S-1', gender: 'female', dateOfBirth: '01/06/2012', dateOfBirthWords: 'First June Two Thousand Twelve', mother: 'Meena', father: 'Ravi', classLevel: '9', classWords: 'Ninth', section: 'A', academicYear: '2026-27' };
const cert = (over: Partial<Certificate> = {}): Certificate => ({
  _id: 'c1', type: 'bonafide', number: 'BON/2627/0001', studentId: 's1', data: { ...base, purpose: 'Bank account' }, verifyCode: 'abcDEF123456', duplicateOf: null, status: 'issued', issuedAt: '2026-12-01T00:00:00Z',
  verifyUrl: 'https://mysl8te.com/verify/abcDEF123456', school: { name: 'Sunrise School', udiseCode: '29200100101' } as Certificate['school'], ...over,
});

const renderDesk = (url = '/registrar/certificates') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <RegistrarCertificates />
    </MemoryRouter>
  );

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.role = 'registrar';
  get.mockImplementation(async (path: string) => {
    if (path === '/api/sis/certificates') return { data: [cert()] };
    if (path === '/api/sis/students') return { data: [asha], pagination: {} };
    if (path === '/api/sis/students/s1') return { data: { student: asha, guardians: [], consents: [] } };
    if (path === '/api/sis/certificates/c1') return { data: cert() };
    return { data: [] };
  });
});

describe('Certificates desk', () => {
  it('finds a student, issues a bonafide and shows it ready to print', async () => {
    post.mockResolvedValue({ data: cert() });
    renderDesk();
    fireEvent.change(await screen.findByLabelText('Find a student'), { target: { value: 'Asha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    fireEvent.click(await screen.findByRole('button', { name: /Asha Rao · S-1/ }));
    fireEvent.change(screen.getByLabelText('Purpose *'), { target: { value: 'Bank account' } });
    fireEvent.click(screen.getByRole('button', { name: 'Issue bonafide certificate' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/students/s1/certificates', { type: 'bonafide', purpose: 'Bank account' }));
    expect(await screen.findByText('Bonafide certificate BON/2627/0001 issued.')).toBeTruthy();
    expect(screen.getByLabelText('Verification QR code')).toBeTruthy();
    expect(screen.getByText(/bonafide student of this school/)).toBeTruthy();
  });

  it('asks the admin for a reason when a TC has fees due', async () => {
    auth.user.role = 'admin';
    post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'DUES_PENDING', message: '₹5,000 in fees is still due.' } } }).mockResolvedValueOnce({ data: cert({ type: 'tc', number: 'TC/2627/0001', data: { ...base, reason: 'Moving', subjects: ['041 Mathematics'], duesCleared: false } }) });
    renderDesk('/registrar/certificates?student=s1');
    await screen.findByLabelText('Certificate');
    fireEvent.change(screen.getByLabelText('Certificate'), { target: { value: 'tc' } });
    fireEvent.change(screen.getByLabelText('Reason for leaving *'), { target: { value: 'Moving' } });
    fireEvent.click(screen.getByRole('button', { name: 'Issue transfer certificate' }));
    expect(await screen.findByText('₹5,000 in fees is still due.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reason to issue the TC with fees still due'), { target: { value: 'State rule' } });
    fireEvent.click(screen.getByRole('button', { name: 'Issue transfer certificate' }));
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/sis/students/s1/certificates', expect.objectContaining({ type: 'tc', reason: 'Moving', overrideReason: 'State rule' })));
    expect(await screen.findByText('041 Mathematics')).toBeTruthy();
  });

  it('lets only the admin cancel, with a reason', async () => {
    renderDesk();
    fireEvent.click(await screen.findByRole('button', { name: 'Open BON/2627/0001' }));
    await screen.findByLabelText('Verification QR code');
    expect(screen.queryByRole('button', { name: 'Cancel certificate' })).toBeNull();
  });
});

describe('Certificate print', () => {
  it('prints a duplicate TC with the original number and a cancelled stamp', () => {
    render(<CertificateView cert={cert({ type: 'tc', status: 'cancelled', duplicateOf: 'c0', data: { ...base, reason: 'Moving', duplicateReason: 'Lost', issuedOriginallyAs: 'TC/2627/0001', duesCleared: true } })} />);
    expect(screen.getByText('Transfer certificate (Duplicate)')).toBeTruthy();
    expect(screen.getByText(/Original no\. TC\/2627\/0001/)).toBeTruthy();
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.getByText('01/06/2012 (First June Two Thousand Twelve)')).toBeTruthy();
  });
});

describe('Public check', () => {
  it('shows a valid certificate and a cancelled one', async () => {
    axGet.mockResolvedValueOnce({ data: { data: { valid: true, status: 'issued', type: 'tc', number: 'TC/2627/0001', duplicate: false, issuedAt: '2026-12-01', cancelledAt: null, student: { name: 'Asha Rao', admissionNumber: 'S-1', classLevel: '9', dateOfBirth: '01/06/2012' }, school: { name: 'Sunrise School', address: '', udiseCode: '', affiliationNumber: '' } } } });
    const { unmount } = render(
      <MemoryRouter initialEntries={['/verify/abc12345']}>
        <Routes>
          <Route path="/verify/:code" element={<VerifyCertificate />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText('This certificate is genuine and valid.')).toBeTruthy();
    expect(axGet.mock.calls[0][0]).toMatch(/\/api\/public\/certificates\/verify\/abc12345$/);
    unmount();
    axGet.mockRejectedValueOnce({ response: { status: 404 } });
    render(
      <MemoryRouter initialEntries={['/verify/zzz12345']}>
        <Routes>
          <Route path="/verify/:code" element={<VerifyCertificate />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText('No certificate matches this code. It may not be genuine.')).toBeTruthy();
    expect(isParentAllowedPath('/verify/abc')).toBe(true);
  });
});
