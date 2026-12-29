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

import { registrarGet, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarAdmissions } from '@/pages/registrar/RegistrarAdmissions';
import { RegistrarAdmissionDetail } from '@/pages/registrar/RegistrarAdmissionDetail';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;

const cycle = { _id: 'c1', name: '2027-28', isOpen: true, seats: [{ classLevel: '1', quota: 'general', capacity: 40 }], requiredDocuments: ['birth_certificate'], admissionNumberPrefix: '2027/' };
const app = {
  _id: 'a1', cycleId: 'c1', applicationNumber: 'APP27-0001', stage: 'accepted', source: 'walk_in', quota: 'general', classLevel: '1',
  applicant: { firstName: 'Asha', lastName: 'Rao' }, guardian: { name: 'Meera Rao', phone: '9876543210' },
  documents: [{ _id: 'd1', type: 'birth_certificate', status: 'verified' }], notes: [], stageHistory: [{ to: 'enquiry', at: '2026-12-01' }],
};

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/registrar/admissions" element={<RegistrarAdmissions />} />
        <Route path="/registrar/admissions/:applicationId" element={<RegistrarAdmissionDetail />} />
        <Route path="/registrar/records/:id" element={<div>Student record page</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Office admissions', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the pipeline with seat use and stage counts', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/admissions/cycles') return { data: [cycle] };
      if (path.endsWith('/seats')) return { data: { cycle, seats: [{ classLevel: '1', quota: 'general', capacity: 40, taken: 12, pipeline: 5, available: 28 }] } };
      return { data: [app], stageCounts: { accepted: 1, enquiry: 3 }, pagination: { total: 1, totalPages: 1 } };
    });
    at('/registrar/admissions');
    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    expect(screen.getByText('12 of 40 taken · 5 in progress')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'All (4)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Enquiry (3)' })).toBeTruthy();
  });

  it('offers an override when seats are full, and enrols an accepted applicant', async () => {
    get.mockResolvedValue({ data: { application: { ...app, stage: 'applied' }, cycle, allowedStages: ['offered', 'rejected'] } });
    post.mockRejectedValueOnce({ isAxiosError: true, response: { data: { code: 'SEATS_FULL', message: 'No general seats left in class 1' } } });
    at('/registrar/admissions/a1');

    fireEvent.click(await screen.findByRole('button', { name: 'Offer a seat' }));
    expect(await screen.findByText('No general seats left in class 1')).toBeTruthy();
    post.mockResolvedValueOnce({ data: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Offer a seat anyway' }));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/api/sis/admissions/applications/a1/stage', expect.objectContaining({ to: 'offered', force: true }))
    );
  });

  const plan = {
    canAdmit: true, academicYear: '2027-28', admissionNumber: '2027/0007', suggestedSection: 'B', seatsLeft: null, requiredDocuments: [],
    sections: [
      { section: 'A', label: '1-A', academicYear: '2027-28', studentCount: 40, capacity: 40 },
      { section: 'B', label: '1-B', academicYear: '2027-28', studentCount: 31, capacity: 40 },
    ],
    feePlans: [{ _id: 'f1', name: 'Tuition', instalments: [
      { _id: 'i1', label: 'Term 1', dueDate: '2027-04-10', amount: 1500000, suggested: false },
      { _id: 'i2', label: 'Term 2', dueDate: '2027-10-10', amount: 1500000, suggested: true },
    ] }],
    guardian: { name: 'Meera Rao', email: 'meera@example.com', alreadyHere: false, hasParentApp: false },
  };
  const detail = (stage: string, documents = app.documents) =>
    get.mockImplementation(async (path: string) =>
      path.endsWith('/admit-plan') ? { data: plan } : { data: { application: { ...app, stage, documents }, cycle, allowedStages: ['withdrawn'] } }
    );

  it('admits an accepted applicant with everything already filled in', async () => {
    detail('accepted');
    post.mockResolvedValue({
      data: {
        student: { _id: 's1', admissionNumber: '2027/0007', classLevel: '1', section: 'B' },
        steps: [
          { key: 'fees', ok: true, bills: 1, total: 1500000 },
          { key: 'parentApp', ok: false, message: 'This email already belongs to a staff or student login.' },
        ],
      },
    });
    at('/registrar/admissions/a1');
    expect(await screen.findByPlaceholderText('2027/0007')).toBeTruthy();
    expect((screen.getByLabelText('Class') as HTMLSelectElement).value).toBe('B');
    expect(screen.getByText('Total ₹15,000.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Admit Asha' }));
    expect(await screen.findByText('Asha is admitted')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/api/sis/admissions/applications/a1/enroll', {
      section: 'B', admissionNumber: undefined, instalmentIds: ['i2'], receivedDocuments: [], guardianEmail: 'meera@example.com', parentApp: true, force: undefined,
    });
    expect(screen.getByText(/1 fee bill made, ₹15,000.00 in all/)).toBeTruthy();
    expect(screen.getByText(/The parent app was not set up: This email already belongs/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the student record' })).toHaveAttribute('href', '/registrar/records/s1');
  });

  it('can admit straight from an enquiry, asking first when papers are missing', async () => {
    detail('enquiry', [{ _id: 'd1', type: 'birth_certificate', status: 'pending' }]);
    post.mockRejectedValueOnce({ isAxiosError: true, response: { data: { code: 'DOCUMENTS_PENDING', message: 'Documents still pending: birth certificate' } } });
    at('/registrar/admissions/a1');
    fireEvent.click(await screen.findByRole('button', { name: 'Admit now' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Admit Asha' }));
    expect(await screen.findByText('Documents still pending: birth certificate')).toBeTruthy();
    post.mockResolvedValueOnce({ data: { student: { _id: 's1', admissionNumber: '2027/0007', classLevel: '1', section: 'B' }, steps: [] } });
    fireEvent.click(screen.getByRole('button', { name: 'Admit anyway' }));
    expect(await screen.findByText('Asha is admitted')).toBeTruthy();
    expect(post).toHaveBeenLastCalledWith('/api/sis/admissions/applications/a1/enroll', expect.objectContaining({ force: true }));
  });
});
