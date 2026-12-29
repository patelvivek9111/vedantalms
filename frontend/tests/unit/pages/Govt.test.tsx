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
vi.mock('axios', () => ({ default: { put: vi.fn() } }));

import axios from 'axios';
import { registrarGet, registrarPost, downloadCsv } from '@/pages/registrar/registrarApi';
import { RegistrarGovt } from '@/pages/registrar/RegistrarGovt';
import { apaarRowsFromCsv, parseCsv, toCsv } from '@/pages/registrar/govtApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const put = (axios as unknown as { put: ReturnType<typeof vi.fn> }).put;
const csv = downloadCsv as unknown as ReturnType<typeof vi.fn>;

const udise = {
  school: { name: 'Sunrise', udiseCode: '29200100101' },
  columns: ['Student PEN', 'Student name'],
  rows: [
    { studentId: 's1', name: 'Asha Rao', classLevel: '5', section: 'A', missing: [], values: ['123', 'ASHA RAO'] },
    { studentId: 's2', name: 'Bilal', classLevel: '5', section: 'A', missing: ['Date of birth', 'Mother tongue'], values: ['', 'BILAL'] },
  ],
  complete: 1,
  enrolment: [{ classLevel: '5', total: 2, gender: { male: 1, female: 1, other: 0, undisclosed: 0 }, category: { general: 1, obc: 1, sc: 0, st: 0, ews: 0, other: 0, undisclosed: 0 }, cwsn: 1, minority: 0 }],
  profileMissing: [],
};
const apaar = {
  counts: { not_started: 1, pending: 0, linked: 1, refused: 0, nogen: 0 },
  total: 2,
  rows: [
    { studentId: 's1', name: 'Asha', admissionNumber: 'A-1', classLevel: '5', section: 'A', pen: '1', apaarId: '123456789012', status: 'linked', note: '', updatedAt: null, consent: 'granted' },
    { studentId: 's2', name: 'Bilal', admissionNumber: 'A-2', classLevel: '5', section: 'A', pen: '', apaarId: '', status: 'not_started', note: '', updatedAt: null, consent: null },
  ],
};

const renderPage = () => render(<MemoryRouter><RegistrarGovt /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation(async (path: string, params?: Record<string, string>) => {
    if (path === '/api/sis/govt/udise') return { data: udise };
    if (path === '/api/sis/govt/cbse') return { data: { type: params?.type, classes: ['9', '11'], school: { name: 'S', affiliationNumber: '', schoolCode: '' }, columns: ['S.No.'], rows: [{ studentId: 's3', name: 'Kiran', classLevel: '9', section: 'B', missing: ['Subjects (3 of 5)'], warnings: ['No APAAR ID'], values: [1] }], complete: 0, profileMissing: ['CBSE affiliation number'] } };
    if (path === '/api/sis/govt/apaar') return { data: apaar };
    if (path === '/api/sis/school-profile') return { data: { name: 'Sunrise', udiseCode: '', board: 'cbse', logo: '' } };
    return { data: null };
  });
  put.mockResolvedValue({ data: { data: {} } });
});

describe('Government returns', () => {
  it('lists UDISE+ gaps with a fix link and downloads the student file', async () => {
    renderPage();
    expect(await screen.findByText('1 of 2 students complete')).toBeTruthy();
    expect(screen.getByText(/missing Date of birth, Mother tongue/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Fix' }).getAttribute('href')).toBe('/registrar/records/s2?tab=details');
    fireEvent.click(screen.getByRole('button', { name: 'Download student file' }));
    expect(csv).toHaveBeenCalledWith('udise-students-29200100101.csv', '"Student PEN","Student name"\r\n"123","ASHA RAO"\r\n"","BILAL"');
  });

  it('shows CBSE candidate gaps and asks for the school codes', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'CBSE registration and LOC' }));
    expect(await screen.findByText('Add the school’s CBSE affiliation number in School profile.')).toBeTruthy();
    expect(screen.getByText(/missing Subjects \(3 of 5\)/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('List'), { target: { value: 'loc' } });
    await waitFor(() => expect(get).toHaveBeenCalledWith('/api/sis/govt/cbse', { type: 'loc', classLevel: undefined }));
  });

  it('updates APAAR status and imports a status sheet', async () => {
    post.mockResolvedValue({ data: { updated: 1, errors: [{ row: 2, message: 'No student with that admission number or PEN' }] } });
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'APAAR' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Update Bilal' }));
    expect(screen.getByText('No APAAR consent recorded yet')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'nogen' } });
    fireEvent.change(screen.getByLabelText('Reason from the portal'), { target: { value: 'Name mismatch' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/sis/govt/apaar/s2', { status: 'nogen', apaarId: '', note: 'Name mismatch' }, expect.anything()));

    const file = new File(['Admission No,APAAR ID\nA-2,111122223333\nZZ,1\n'], 'apaar.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('APAAR status sheet'), { target: { files: [file] } });
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/govt/apaar/import', { rows: [{ admissionNumber: 'A-2', apaarId: '111122223333' }, { admissionNumber: 'ZZ', apaarId: '1' }] }));
    expect(await screen.findByText(/Updated 1 student\. 1 row\(s\) skipped: row 2/)).toBeTruthy();
  });

  it('saves the school profile', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'School profile' }));
    fireEvent.change(await screen.findByLabelText('UDISE+ code (11 digits)'), { target: { value: '29200100101' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save school profile' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/api/sis/school-profile', expect.objectContaining({ udiseCode: '29200100101' }), expect.anything()));
  });

  it('reads CSV with quotes and builds CSV back', () => {
    expect(parseCsv('a,"b,c"\r\n"x ""y""",z\n')).toEqual([['a', 'b,c'], ['x "y"', 'z']]);
    expect(apaarRowsFromCsv('PEN,Status,Reason\n99,NOGEN,Mismatch\n')).toEqual([{ pen: '99', status: 'NOGEN', note: 'Mismatch' }]);
    expect(toCsv(['a'], [['x"y']])).toBe('"a"\r\n"x""y"');
  });
});
