import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { RegistrarCatalog } from '@/pages/registrar/RegistrarCatalog';
import { registrarGet, registrarPatch, registrarPost } from '@/pages/registrar/registrarApi';

let user: Record<string, unknown> = { role: 'registrar' };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('@/pages/registrar/registrarApi', () => ({ registrarGet: vi.fn(), registrarPatch: vi.fn(), registrarPost: vi.fn() }));

const course = (fields: object) => ({
  _id: 'a', title: 'Algebra', courseCode: 'ALG', subject: 'Mathematics', levels: ['8'], instructor: 'Ada Rao', term: 'Term 1',
  isPublic: true, hidden: [], closed: null, joining: '', joiningNow: 'approval', studentCount: 3, limit: 20, ...fields,
});
const options = { mode: 'school', joining: 'approval', ownClassOnly: true, subjects: ['Mathematics', 'Science'], levels: ['8', '9'] };

describe('Office course catalog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    user = { role: 'registrar' };
    vi.mocked(registrarGet).mockImplementation(async (path: string) =>
      path.includes('options')
        ? { data: options }
        : { data: [course({}), course({ _id: 'b', title: 'Biology', subject: 'bio', isPublic: false, hidden: ['setting_off', 'no_dates'] })] }
    );
  });
  const open = async () => {
    render(<MemoryRouter><RegistrarCatalog /></MemoryRouter>);
    await screen.findByText('Algebra');
  };

  it('says what students can see and why the rest is hidden', async () => {
    await open();
    expect(screen.getByText(/Students can see 1 of 2 courses/)).toBeInTheDocument();
    expect(screen.getByText(/switched off for the catalog, no start or end date/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'hidden' } });
    expect(screen.queryByText('Algebra')).not.toBeInTheDocument();
    expect(screen.getByText('Biology')).toBeInTheDocument();
  });

  it('switches a course on and says when it still will not show', async () => {
    vi.mocked(registrarPatch).mockResolvedValue({ data: course({ _id: 'b', title: 'Biology', hidden: ['no_dates'] }) });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Show Biology' }));
    expect(await screen.findByText(/Biology is switched on, but stays hidden: no start or end date/)).toBeInTheDocument();
    expect(registrarPatch).toHaveBeenCalledWith('/api/registrar/catalog/courses/b', { isPublic: true });
  });

  it('edits the classes and joining of one course', async () => {
    vi.mocked(registrarPatch).mockResolvedValue({ data: course({ levels: ['8', '9'], joining: 'direct', joiningNow: 'direct' }) });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Algebra' }));
    fireEvent.click(screen.getByLabelText('9'));
    fireEvent.change(screen.getByLabelText('How students join'), { target: { value: 'direct' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(registrarPatch).toHaveBeenCalledWith('/api/registrar/catalog/courses/a', { subject: 'Mathematics', levels: ['8', '9'], joining: 'direct' })
    );
  });

  it('saves the rules and tidies a subject that is not on the list', async () => {
    vi.mocked(registrarPatch).mockResolvedValue({ data: { ...options, joining: 'direct' } });
    vi.mocked(registrarPost).mockResolvedValue({ data: { moved: 1 } });
    await open();
    fireEvent.click(screen.getByRole('tab', { name: 'Rules and subjects' }));
    fireEvent.click(screen.getByLabelText(/Students enroll themselves/));
    await waitFor(() => expect(registrarPatch).toHaveBeenCalledWith('/api/registrar/catalog/settings', { joining: 'direct' }));
    fireEvent.change(screen.getByLabelText('Change bio to'), { target: { value: 'Science' } });
    expect(await screen.findByText('1 course changed from bio to Science')).toBeInTheDocument();
    expect(within(screen.getByRole('tablist')).getAllByRole('tab')).toHaveLength(2);
  });

  it('keeps the rules from branch staff', async () => {
    user = { role: 'registrar', branchAccountId: 'x' };
    await open();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });
});
