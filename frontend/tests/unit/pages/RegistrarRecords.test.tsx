import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
}));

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

  it('lists enrolled students and opens a new record after adding one', async () => {
    get.mockImplementation(async (path: string) => {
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
    at('/registrar/records/s1');

    expect(await screen.findByText('Meera Rao')).toBeTruthy();
    expect(screen.getByText(/on file: XXXX XXXX 9012/)).toBeTruthy();
    expect(screen.getByText('Photos in publications: granted')).toBeTruthy();
    expect(screen.getByDisplayValue('Peanuts')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save student record' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    const [path, body] = patch.mock.calls[0];
    expect(path).toBe('/api/sis/students/s1');
    expect(body.ids.aadhaar).toBeUndefined();
    expect(body.medical.allergies).toBe('Peanuts');

    fireEvent.click(screen.getByLabelText('Pays fees'));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/sis/guardian-links/l1', { isFeePayer: true }));
  });
});
