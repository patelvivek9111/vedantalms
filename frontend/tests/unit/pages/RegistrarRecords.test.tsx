import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
}));

const auth = { user: { role: 'registrar' }, logout: vi.fn() };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { registrarGet, registrarPatch, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarRecords } from '@/pages/registrar/RegistrarRecords';
import { RegistrarRecordDetail } from '@/pages/registrar/RegistrarRecordDetail';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;

const student = {
  _id: 's1',
  admissionNumber: 'ADM-7',
  firstName: 'Asha',
  lastName: 'Rao',
  status: 'enrolled',
  classLevel: '8',
  section: 'A',
  ids: { apaarStatus: 'pending', aadhaarLast4: '9012' },
  medical: { allergies: 'Peanuts' },
};

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/registrar/records" element={<RegistrarRecords />} />
        <Route path="/registrar/records/:recordId" element={<RegistrarRecordDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Office student records', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists students straight away, and opens a new record after adding one', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/students/without-record') return { data: [], pagination: { page: 1, total: 0, totalPages: 0 } };
      if (path === '/api/sis/students') return { data: [student], pagination: { page: 1, total: 1, totalPages: 1 } };
      return { data: { student: { ...student, _id: 's2', admissionNumber: 'ADM-8' }, guardians: [], consents: [], currentConsent: {} } };
    });
    post.mockResolvedValue({ data: { _id: 's2' } });
    at('/registrar/records');

    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    expect(screen.getByText(/Adm ADM-7 · Class 8-A/)).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/api/sis/students', expect.objectContaining({ status: 'enrolled', page: 1 }));

    fireEvent.click(screen.getByRole('button', { name: 'Add student' }));
    const form = screen.getByRole('form', { name: 'Add student' });
    fireEvent.change(form.querySelectorAll('input')[0], { target: { value: 'ADM-8' } });
    fireEvent.change(form.querySelectorAll('input')[1], { target: { value: 'Ravi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and open' }));

    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/students', expect.objectContaining({ admissionNumber: 'ADM-8', firstName: 'Ravi' })));
    expect(await screen.findByText(/Adm ADM-8/)).toBeTruthy();
  });

  it('starts from a search when picking a student for a job', () => {
    at('/registrar/records?job=leaving');
    expect(screen.getByText(/Search for a student/)).toBeTruthy();
    expect(get).not.toHaveBeenCalledWith('/api/sis/students', expect.anything());
  });

  it('lists students who only have a login, and creates records for the ticked ones in a class', async () => {
    const login = (id: string, firstName: string, extra = {}) => ({ _id: id, firstName, lastName: 'Patel', email: `${id}@school.test`, match: null, ...extra });
    let waiting = [
      login('u1', 'Vivek'),
      login('u2', 'Meera'),
      login('u3', 'Ravi', { match: { recordId: 's9', admissionNumber: 'ADM-9', sure: true } }),
      login('u4', 'Zoya', { match: { recordId: 's8', admissionNumber: 'ADM-8', sure: false } }),
    ];
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/students/without-record') return { data: waiting, pagination: { page: 1, total: waiting.length, totalPages: 1 } };
      if (path === '/api/sis/students') return { data: [], pagination: { page: 1, total: 0, totalPages: 0 } };
      if (path.includes('/classes')) return { data: [{ _id: 'c1', classLevel: '8', section: 'A', label: '8-A', academicYear: '2026-27' }] };
      return { data: [] };
    });
    post.mockImplementation(async () => {
      waiting = waiting.slice(2);
      return { data: { created: [{ userId: 'u1', recordId: 'r1', name: 'Vivek Patel', admissionNumber: 'ADM-1' }], skipped: [{ userId: 'u2', name: 'Meera Patel', reason: 'their login is suspended' }] } };
    });
    at('/registrar/records');

    expect(await screen.findByText('No Office record yet (4)')).toBeTruthy();
    expect(screen.queryByText(/No student records yet/)).toBeNull();
    expect(screen.getByText('Link to record ADM-9').getAttribute('href')).toBe('/registrar/records/s9?tab=details');
    expect((screen.getByLabelText(/Tick Ravi Patel/) as HTMLInputElement).disabled).toBe(true);

    fireEvent.click(screen.getByLabelText('Tick everyone'));
    expect((screen.getByLabelText(/Tick Zoya Patel/) as HTMLInputElement).checked).toBe(false);
    const form = within(screen.getByRole('form', { name: 'Create Office records' }));
    await form.findByRole('option', { name: /8-A/ });
    fireEvent.change(form.getByLabelText('Class'), { target: { value: '8|A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create 2 records' }));

    expect(await screen.findByText('Vivek Patel now has an Office record.')).toBeTruthy();
    expect(screen.getByText('Meera Patel: their login is suspended')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/api/sis/students/from-logins', { userIds: ['u1', 'u2'], classLevel: '8', section: 'A', programId: undefined, semester: undefined });
    expect(await screen.findByText('No Office record yet (2)')).toBeTruthy();
  });

  it('lists past students who can still sign in, and asks before ending access', async () => {
    let left = [{ ...student, status: 'transferred', userId: 'u1' }];
    get.mockImplementation(async (path: string) => (path === '/api/sis/students' ? { data: left, pagination: { page: 1, total: left.length, totalPages: 1 } } : { data: [] }));
    post.mockImplementation(async () => {
      left = [];
      return { data: { ended: 1 } };
    });
    at('/registrar/records?login=left');

    fireEvent.click(await screen.findByRole('button', { name: 'End access for Asha Rao' }));
    expect(get).toHaveBeenCalledWith('/api/sis/students', expect.objectContaining({ login: 'left', status: undefined }));
    expect(screen.getByText('End access for Asha Rao?')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, end access' }));
    expect(await screen.findByText('1 student can no longer sign in.')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/api/sis/students/end-left-access', { studentIds: ['s1'] });
    expect(await screen.findByText('No past students can still sign in.')).toBeTruthy();
  });

  it('shows the record with guardians and consent, and sends Aadhaar only when typed', async () => {
    get.mockResolvedValue({
      data: {
        student,
        guardians: [
          {
            link: { _id: 'l1', guardianId: 'g1', relationship: 'mother', isPrimary: true, canPickUp: true, livesWithStudent: true, receivesCommunication: true, canViewRecords: true, isFeePayer: false },
            guardian: { _id: 'g1', firstName: 'Meera', lastName: 'Rao', phone: '9876543210' },
          },
        ],
        consents: [{ _id: 'c1', guardianId: 'g1', purpose: 'photo_publication', decision: 'granted', method: 'paper_form', decidedAt: '2026-06-01' }],
        currentConsent: { photo_publication: 'granted' },
      },
    });
    patch.mockResolvedValue({ data: student });
    at('/registrar/records/s1?tab=details');

    expect(await screen.findByText(/on file: XXXX XXXX 9012/)).toBeTruthy();
    expect(screen.getByDisplayValue('Peanuts')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save student record' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    const [path, body] = patch.mock.calls[0];
    expect(path).toBe('/api/sis/students/s1');
    expect(body.ids.aadhaar).toBeUndefined();
    expect(body.medical.allergies).toBe('Peanuts');

    fireEvent.click(screen.getByRole('tab', { name: 'Family' }));
    expect(screen.getByText('Meera Rao')).toBeTruthy();
    expect(screen.getByText('Photos in publications: granted')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Pays fees'));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/sis/guardian-links/l1', { isFeePayer: true }));
  });
});

describe('Office student import', () => {
  beforeEach(() => vi.clearAllMocks());

  it('checks the file first, then imports, and lists rows with problems', async () => {
    const { RegistrarRecordsImport } = await import('@/pages/registrar/RegistrarRecordsImport');
    const onDone = vi.fn();
    post
      .mockResolvedValueOnce({
        data: {
          dryRun: true,
          summary: { rows: 2, create: 1, update: 0, errors: 1, guardians: 1 },
          rows: [
            { line: 2, admissionNumber: 'A1', name: 'Asha Rao', action: 'create', guardians: 1, errors: [] },
            { line: 3, admissionNumber: 'B1', name: 'Bad Row', action: 'error', guardians: 0, errors: ['Date "31/02/2015" does not exist'] },
          ],
        },
      })
      .mockResolvedValueOnce({
        data: {
          dryRun: false,
          summary: { rows: 2, create: 1, update: 0, errors: 1, guardians: 1 },
          results: { created: 1, updated: 0, guardiansLinked: 1, failed: 0 },
          rows: [],
        },
      });
    render(<RegistrarRecordsImport onDone={onDone} />);

    expect((screen.getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(true);
    const file = new File(['admission_number,first_name\nA1,Asha\n'], 'students.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('Spreadsheet file'), { target: { files: [file] } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Check file' }) as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(screen.getByRole('button', { name: 'Check file' }));
    expect(await screen.findByText(/1 new, 0 to update, 1 with problems/)).toBeTruthy();
    expect(screen.getByText(/does not exist/)).toBeTruthy();
    expect(post).toHaveBeenLastCalledWith('/api/sis/students/import', { csvText: 'admission_number,first_name\nA1,Asha\n', dryRun: true });

    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/Imported: 1 new, 0 updated, 1 guardians linked/)).toBeTruthy();
    expect(post).toHaveBeenLastCalledWith('/api/sis/students/import', expect.objectContaining({ dryRun: false }));
    expect(onDone).toHaveBeenCalled();
  });

  it('turns cells with commas or quotes into valid CSV when reading a sheet', async () => {
    const { fileToCsvText } = await import('@/pages/registrar/RegistrarRecordsImport');
    const plain = new File(['a,b\n1,2'], 'x.csv');
    expect(await fileToCsvText(plain)).toBe('a,b\n1,2');

    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Students');
    ws.addRow(['admission_number', 'address', 'date_of_birth']);
    ws.addRow(['A1', '12, "MG" Road', new Date(Date.UTC(2014, 7, 14))]);
    const buf = await wb.xlsx.writeBuffer();
    const sheet = new File([buf as ArrayBuffer], 'register.xlsx');
    expect(await fileToCsvText(sheet)).toBe('admission_number,address,date_of_birth\nA1,"12, ""MG"" Road",2014-08-14');
  });
});
