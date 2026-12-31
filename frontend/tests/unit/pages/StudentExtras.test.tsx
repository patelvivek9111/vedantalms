import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

import { registrarGet } from '@/pages/registrar/registrarApi';
import { StudentHistory, StudentPapers, StudentSiblings } from '@/pages/registrar/StudentExtras';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
beforeEach(() => vi.clearAllMocks());

describe('Student record extras', () => {
  it('lists brothers and sisters with a link', async () => {
    get.mockResolvedValue({ data: [{ student: { _id: 's2', admissionNumber: 'S-2', firstName: 'Ravi', classLevel: '2', section: 'B', status: 'enrolled' }, through: ['Mom'] }] });
    render(<MemoryRouter><StudentSiblings studentId="s1" /></MemoryRouter>);
    expect((await screen.findByText('Ravi')).closest('a')?.getAttribute('href')).toBe('/registrar/records/s2');
    expect(document.body.textContent).toContain('through Mom');
  });

  it('shows papers and what is still missing', async () => {
    get.mockResolvedValue({ data: { types: ['Birth certificate', 'Aadhaar card', 'Other'], documents: [{ _id: 'd1', type: 'Birth certificate', status: 'verified', fileName: 'bc.pdf', updatedAt: '' }] } });
    render(<StudentPapers studentId="s1" />);
    expect(await screen.findByText('View scan')).toBeTruthy();
    expect(document.body.textContent).toContain('Not recorded: Aadhaar card.');
  });

  it('shows who changed what', async () => {
    get.mockResolvedValue({ data: [{ at: '2026-12-15T05:00:00Z', by: 'Office T', action: 'sis.student.updated', text: 'Details changed', detail: '', changes: [{ field: 'Section', from: 'A', to: 'B' }, { field: 'Medical notes', from: '', to: '', note: 'changed' }] }] });
    render(<StudentHistory studentId="s1" />);
    fireEvent.click(screen.getByText('Show'));
    expect(await screen.findByText('Section: A → B')).toBeTruthy();
    expect(screen.getByText('Medical notes changed')).toBeTruthy();
    expect(document.body.textContent).toContain('15 Dec 2026');
  });
});
