import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
const auth = { user: { role: 'registrar' }, logout: vi.fn() };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { registrarGet } from '@/pages/registrar/registrarApi';
import { OfficeHome } from '@/pages/registrar/OfficeHome';
import { OfficeSearch } from '@/pages/registrar/OfficeSearch';
import { RegistrarRecords } from '@/pages/registrar/RegistrarRecords';
import { readQuery, searchOffice, type FoundStudent } from '@/pages/registrar/officeJobs';
import { buildOfficeMenu, resolveOfficeModules } from '@/pages/registrar/officeNav';
import { getRegistrarModeFlags } from '@/pages/registrar/registrarMode';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const menuFor = (role: string, mode = 'school') => {
  const flags = getRegistrarModeFlags(mode);
  return buildOfficeMenu({ role, modeNav: flags.nav, modeLabels: flags.navLabels, modules: resolveOfficeModules(mode, undefined) });
};
const meera: FoundStudent = { _id: 's1', firstName: 'Meera', lastName: 'Iyer', admissionNumber: 'A-4', classLevel: '1', section: 'A', status: 'enrolled' };
const old: FoundStudent = { ...meera, _id: 's2', lastName: 'Das', status: 'transferred' };
const find = (text: string, students: FoundStudent[] = [], role = 'registrar', mode = 'school') => searchOffice(text, menuFor(role, mode), students, role);

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.role = 'registrar';
});

describe('Office search results', () => {
  it('finds jobs by the words staff use, with a small typo', () => {
    expect(find('transfer certificate')[0]).toMatchObject({ kind: 'Job', to: '/registrar/records?job=leaving' });
    expect(find('tc')[0].to).toBe('/registrar/records?job=leaving');
    expect(find('promote')[0].to).toBe('/registrar/year-end');
    expect(find('bonafied')[0].to).toBe('/registrar/certificates');
    expect(find('how do i send a notice')[0].to).toBe('/registrar/circulars?tab=write');
    expect(find('zzz')).toEqual([]);
  });

  it('splits a name from a job, and offers that job for the student first', () => {
    expect(readQuery('meera fees')).toEqual({ who: 'meera', what: ['fees'] });
    expect(readQuery('Bill')).toEqual({ who: 'Bill', what: [] });
    expect(readQuery('6-A')).toEqual({ who: '6-A', what: [] });
    expect(find('meera fees', [meera]).slice(0, 2)).toEqual([
      expect.objectContaining({ label: 'See what Meera Iyer owes', to: '/registrar/records/s1?tab=fees' }),
      expect.objectContaining({ kind: 'Student', to: '/registrar/records/s1' }),
    ]);
    // Someone who has left has no class to change.
    expect(find('meera class', [old]).map((r) => r.to)).not.toContain('/registrar/records/s2?do=class');
  });

  it('offers only what this person and this school can open', () => {
    expect(find('collect payment').map((r) => r.label)).not.toContain('Collect a payment');
    expect(find('collect payment', [], 'admin')[0].to).toBe('/registrar/fees?tab=collect');
    expect(find('salary')).toEqual([]);
    expect(find('promote', [], 'registrar', 'college').map((r) => r.to)).not.toContain('/registrar/year-end');
    expect(find('promote', [], 'registrar', 'college')[0].to).toBe('/registrar/semester-end');
    expect(find('certificate', [], 'department_admin')).toEqual([]);
  });

  it('only offers jobs that lead to a page in the Office', () => {
    const m = menuFor('admin');
    const pages = m.allowed.map((i) => i.to);
    for (const word of ['fees', 'student', 'class', 'staff', 'report', 'add', 'attendance', 'import']) {
      for (const r of searchOffice(word, m, [], 'admin')) expect(pages).toContain(r.to.split('?')[0]);
    }
  });
});

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

describe('Office search box', () => {
  const show = (role = 'registrar') =>
    render(
      <MemoryRouter initialEntries={['/registrar/dashboard']}>
        <OfficeSearch menu={menuFor(role)} role={role} />
        <Where />
      </MemoryRouter>
    );
  const type = (value: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value } });

  it('finds a student, moves with the keyboard and opens the choice', async () => {
    get.mockResolvedValue({ data: [meera] });
    show();
    fireEvent.keyDown(window, { key: '/' });
    expect(screen.getByRole('combobox')).toHaveFocus();
    type('meera');
    expect(await screen.findByRole('option', { name: /Meera Iyer Class 1-A · A-4/ })).toHaveAttribute('aria-selected', 'true');
    expect(get).toHaveBeenCalledWith('/api/sis/students', { search: 'meera', limit: 5 });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(screen.getByTestId('where').textContent).toBe('/registrar/records/s1?tab=fees');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('shows the latest name only, and points to Help when nothing fits', async () => {
    get.mockImplementation(async (_: string, p: { search: string }) => ({ data: p.search === 'meera' ? [meera] : [] }));
    show();
    type('meera');
    await screen.findByRole('option', { name: /^Meera Iyer/ });
    type('qwxyz');
    expect(screen.queryByRole('option', { name: /^Meera Iyer/ })).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: /Search Help for/ }));
    expect(screen.getByTestId('where').textContent).toBe('/help?q=qwxyz');
  });

  it('never looks up students for staff who cannot see them', async () => {
    show('department_admin');
    type('terms');
    expect(await screen.findByRole('option', { name: /Terms/ })).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('Office home', () => {
  const show = () => render(<MemoryRouter><OfficeHome /></MemoryRouter>);
  beforeEach(() => get.mockImplementation(async (path: string) => (path === '/api/sis/students' ? { data: [], pagination: { total: 3 } } : { data: null })));

  it('starts with jobs, then what is waiting', async () => {
    show();
    const jobs = screen.getByRole('region', { name: 'What do you need to do?' });
    expect(within(jobs).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([
      '/registrar/admissions', '/registrar/fees', '/registrar/certificates', '/registrar/records?job=class', '/registrar/circulars?tab=write', '/registrar/records?job=leaving',
    ]);
    expect(await screen.findByText('3 enrolled students have no login linked to their record')).toBeTruthy();
    expect(screen.getByText('3 students who left can still sign in')).toBeTruthy();
  });

  it('lets only an admin collect a payment', () => {
    auth.user.role = 'admin';
    show();
    expect(screen.getByRole('link', { name: /Collect a payment/ })).toHaveAttribute('href', '/registrar/fees?tab=collect');
  });
});

describe('Picking a student for a job', () => {
  it('asks who is leaving and goes straight to the leaving page', async () => {
    get.mockImplementation(async (path: string) => (path === '/api/sis/students' ? { data: [meera, old], pagination: { total: 2, totalPages: 1 } } : { data: [] }));
    render(
      <MemoryRouter initialEntries={['/registrar/records?job=leaving&search=meera']}>
        <Routes>
          <Route path="/registrar/records" element={<RegistrarRecords />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { name: 'Who is leaving?' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('link', { name: 'Choose Meera Iyer' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/registrar/records/s1/leaving'));
  });
});
