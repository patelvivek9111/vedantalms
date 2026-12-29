import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
}));
const settings = { institutionMode: 'college', officeModules: undefined as string[] | undefined };
vi.mock('@/services/academicApi', () => ({ fetchAcademicSettings: vi.fn(async () => ({ success: true, data: settings })) }));
const auth = { user: { _id: 'u1', role: 'student' } };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import { registrarGet, registrarPatch, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarSemesterEnd } from '@/pages/registrar/RegistrarSemesterEnd';
import { StudentCollegeCard } from '@/pages/registrar/StudentCollegeCard';
import { currentTerm } from '@/pages/college/MyCollege';
import { CollegeOnly } from '@/pages/college/CollegeOnly';
import type { StudentDetail } from '@/pages/registrar/sisPeopleApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;

const row = (id: string, firstName: string, over = {}) => ({ student: { _id: id, firstName, admissionNumber: `U-${id}` }, sgpa: 8, cgpa: 8, creditsEarned: 8, backlogs: [], blockers: [], notes: [], suggested: 'up', ...over });
const overview = (over = {}) => ({
  terms: [{ _id: 't1', name: 'Odd 2026', endDate: '2026-12-01' }],
  term: { _id: 't1', name: 'Odd 2026', endDate: '2026-12-01' },
  programmes: [{ _id: 'p1', code: 'BSC', name: 'BSc Physics', isActive: true, semesters: 6 }],
  groups: [{ programId: 'p1', code: 'BSC', name: 'BSc Physics', semester: 1, waiting: 3, decided: 0, last: false }],
  unplaced: [],
  unplacedCount: 0,
  ...over,
});
const detail = {
  term: { _id: 't1', name: 'Odd 2026' },
  program: { _id: 'p1', code: 'BSC', name: 'BSc Physics' },
  semester: 1,
  semesters: 6,
  last: false,
  waiting: [row('s1', 'Asha'), row('s2', 'Bilal', { suggested: 'stay', backlogs: ['MAT101', 'PHY101'], blockers: ['2 failed courses, and the programme allows 1'] }), row('s3', 'Chitra', { suggested: '', blockers: ['No published result yet for PHY101'] })],
  decided: [],
};
const page = () => render(<MemoryRouter><RegistrarSemesterEnd /></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  settings.institutionMode = 'college';
  post.mockResolvedValue({ data: { moved: 2, placed: 1 } });
});

describe('Semester end', () => {
  it('fills in the suggestions, leaves undecided students for later and asks why a rule is passed', async () => {
    get.mockImplementation(async (p: string) => ({ data: p.endsWith('/semester-end') ? overview() : detail }));
    page();
    fireEvent.click(await screen.findByRole('button', { name: /BSC semester 1/ }));
    const bilal = await screen.findByLabelText('What happens to Bilal');
    expect((bilal as HTMLSelectElement).value).toBe('stay');
    expect(screen.getByText(/1 moves up, 1 stays, 1 left for later/)).toBeTruthy();

    fireEvent.change(bilal, { target: { value: 'up' } });
    const confirm = screen.getByRole('button', { name: 'Confirm 2 students' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Why Bilal can go past the rules/), { target: { value: 'Dean allowed' } });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/sis/college/semester-end/t1/p1/1', { moves: [{ studentId: 's1', to: 'up' }, { studentId: 's2', to: 'up' }], reason: 'Dean allowed' })
    );
    expect(await screen.findByText('2 students decided in BSC semester 1.')).toBeTruthy();
  });

  it('places students who have no programme or semester', async () => {
    get.mockResolvedValue({ data: overview({ groups: [], unplacedCount: 1, unplaced: [{ _id: 's9', name: 'Dev', admissionNumber: 'U-9', semester: 0 }] }) });
    page();
    fireEvent.click(await screen.findByLabelText(/Tick all/));
    fireEvent.change(screen.getByLabelText('Semester now'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Place 1 student' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/college/placements', { studentIds: ['s9'], programId: 'p1', semester: 3, batch: undefined }));
  });
});

describe('Programme and semester on the student record', () => {
  it('starts a new programme in semester 1 and saves it', async () => {
    get.mockResolvedValue({ data: [{ _id: 'p1', code: 'BSC', name: 'BSc Physics', level: 'ug', hasStructure: true, semesters: 6 }, { _id: 'p2', code: 'SCI', name: 'Science', level: 'school', semesters: 8 }] });
    patch.mockResolvedValue({ data: {} });
    const changed = vi.fn();
    render(<MemoryRouter><StudentCollegeCard recordId="s1" onChanged={changed} detail={{ student: { _id: 's1', firstName: 'Asha' }, guardians: [], consents: [], currentConsent: {} } as unknown as StudentDetail} /></MemoryRouter>);
    await screen.findByRole('option', { name: 'BSC BSc Physics' });
    expect(screen.queryByRole('option', { name: /Science/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Programme'), { target: { value: 'p1' } });
    expect(within(screen.getByLabelText('Semester')).getAllByRole('option')).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'Save programme' }));
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith('/api/sis/students/s1', { programId: 'p1', college: { semester: 1, batch: '', universityEnrollmentNumber: '' } });
  });
});

describe('The student’s semester page', () => {
  it('opens on the term they can choose courses in', () => {
    const now = Date.parse('2026-12-29');
    const terms = [{ _id: 'next', name: 'Next', startDate: '2027-06-01' }, { _id: 'open', name: 'Open', enrollmentOpenDate: '2026-12-20', enrollmentCloseDate: '2027-01-10' }, { _id: 'now', name: 'Now', startDate: '2026-07-01', endDate: '2026-12-31' }];
    expect(currentTerm(terms, now)?._id).toBe('open');
    expect(currentTerm([terms[0], terms[2]], now)?._id).toBe('now');
    expect(currentTerm([], now)).toBeUndefined();
  });

  it('is there for a college and not for a school', async () => {
    const show = () => render(<MemoryRouter><CollegeOnly>college page</CollegeOnly></MemoryRouter>);
    auth.user._id = 'college-student';
    const first = show();
    expect(await screen.findByText('college page')).toBeTruthy();
    first.unmount();
    settings.institutionMode = 'school';
    auth.user._id = 'school-student';
    show();
    await waitFor(() => expect(screen.queryByText('college page')).toBeNull());
  });
});
