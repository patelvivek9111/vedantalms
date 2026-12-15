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

    fireEvent.click(await screen.findByRole('button', { name: 'Offered' }));
    expect(await screen.findByText('No general seats left in class 1')).toBeTruthy();
    post.mockResolvedValueOnce({ data: {} });
    fireEvent.click(screen.getByRole('button', { name: 'Override and move to Offered' }));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/api/sis/admissions/applications/a1/stage', expect.objectContaining({ to: 'offered', force: true }))
    );
  });

  it('enrols with an automatic admission number', async () => {
    get.mockResolvedValue({ data: { application: app, cycle, allowedStages: ['withdrawn'] } });
    post.mockResolvedValue({ data: { student: { _id: 's1', admissionNumber: '2027/0001' } } });
    at('/registrar/admissions/a1');
    expect(await screen.findByPlaceholderText('Automatic (2027/…)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Enrol student' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/admissions/applications/a1/enroll', { section: '', admissionNumber: undefined }));
  });
});
