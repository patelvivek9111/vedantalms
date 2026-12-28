import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { put: vi.fn() } }));
const auth = { user: { role: 'registrar' }, logout: vi.fn() };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import axios from 'axios';
import { registrarGet, registrarPost, registrarPatch } from '@/pages/registrar/registrarApi';
import { RegistrarExams } from '@/pages/registrar/RegistrarExams';
import { TeacherExams } from '@/pages/exams/TeacherExams';
import { ReportCardView } from '@/pages/exams/ReportCardView';
import { ParentHome } from '@/pages/parent/ParentHome';
import type { ReportCard } from '@/pages/registrar/examsApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;
const put = (axios as unknown as { put: ReturnType<typeof vi.fn> }).put;

const asha = { _id: 's1', firstName: 'Asha', admissionNumber: 'E-1', rollNumber: '1', classLevel: '9', section: 'A' };
const bilal = { _id: 's2', firstName: 'Bilal', admissionNumber: 'E-2', rollNumber: '2', classLevel: '9', section: 'A' };
const comps = [{ key: 'theory', label: 'Theory', maxMarks: 80 }, { key: 'internal', label: 'Internal', maxMarks: 20 }];
const exam = (over = {}) => ({ _id: 'e1', academicYear: '2026-27', name: 'Half-yearly', term: 'Term 1', weight: 1, classLevels: ['9'], components: comps, papers: [], status: 'draft', ...over });
const sheet = (editable = true) => ({
  exam: { _id: 'e1', name: 'Half-yearly', status: editable ? 'marks_open' : 'locked', components: comps },
  subject: 'Mathematics',
  classLabel: '9-A',
  editable,
  rows: [
    { student: asha, marks: { theory: 70 }, absent: false, total: 70, remark: '' },
    { student: bilal, marks: {}, absent: false, total: null, remark: '' },
  ],
});
const card = (over: Partial<ReportCard> = {}): ReportCard => ({
  school: 'Sunrise School',
  format: 'cbse',
  academicYear: '2026-27',
  student: { ...asha, dateOfBirth: '2012-05-01' },
  terms: ['Term 1'],
  exams: [{ _id: 'e1', name: 'Half-yearly', term: 'Term 1', components: comps, status: 'published' }],
  rows: [
    { subject: 'Mathematics', terms: [{ term: 'Term 1', percent: 90, grade: 'A2', cells: [{ examId: 'e1', exam: 'Half-yearly', marks: { theory: 72, internal: 18 }, total: 90, max: 100, absent: false }] }], percent: 90, grade: 'A2', passed: true },
    { subject: 'English', terms: [{ term: 'Term 1', percent: 25, grade: 'E', cells: [{ examId: 'e1', exam: 'Half-yearly', marks: null, total: null, max: 100, absent: true }] }], percent: 25, grade: 'E', passed: false },
  ],
  overall: { percent: 57.5, grade: 'C1', result: 'compartment', division: 'Second division', failedSubjects: 1, rank: null },
  attendance: { percent: 92, daysCounted: 50, counts: {} },
  assessments: [{ term: 'Term 1', coScholastic: { 'Work Education': 'A' }, holistic: { 'Cognitive development': 'proficient' }, teacherRemarks: 'Curious and kind.', strengths: 'Puzzles' }],
  areas: ['Work Education'],
  domains: ['Cognitive development'],
  scale: [{ min: 91, grade: 'A1', point: 10 }, { min: 0, grade: 'E', point: 0 }],
  passPercent: 33,
  principalName: 'R. Iyer',
  promotion: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.role = 'registrar';
  put.mockImplementation(async (path: string) => ({ data: { data: path.includes('/marks/') ? sheet() : {} } }));
  post.mockResolvedValue({ data: {} });
  patch.mockResolvedValue({ data: {} });
});

describe('Office exams desk', () => {
  it('creates an exam with marks columns and opens marks entry', async () => {
    let exams = [] as ReturnType<typeof exam>[];
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/exams') return { data: exams };
      return { data: [] };
    });
    post.mockImplementation(async (path: string, body: Record<string, unknown>) => {
      if (path === '/api/sis/exams') exams = [exam({ name: body.name as string })];
      return { data: {} };
    });
    render(<RegistrarExams />);
    fireEvent.click(await screen.findByRole('button', { name: 'New exam' }));
    const form = screen.getByRole('region', { name: 'Exam form' });
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Half-yearly' } });
    fireEvent.change(within(form).getByLabelText('Classes'), { target: { value: '9, 10' } });
    fireEvent.click(within(form).getByRole('button', { name: '+ Add paper' }));
    fireEvent.change(within(form).getByLabelText('Subject'), { target: { value: 'Mathematics' } });
    fireEvent.change(within(form).getByLabelText('Date'), { target: { value: '2026-09-20' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create exam' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/sis/exams', expect.objectContaining({
        name: 'Half-yearly',
        classLevels: ['9', '10'],
        components: [{ key: undefined, label: 'Theory', maxMarks: 80 }, { key: undefined, label: 'Internal', maxMarks: 20 }],
        papers: [expect.objectContaining({ classLevel: '9', subject: 'Mathematics', date: '2026-09-20' })],
      }))
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Open marks entry' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/exams/e1/status', { status: 'marks_open' }));
  });

  it('only shows "Take back results" to the school admin', async () => {
    get.mockImplementation(async (path: string) => (path === '/api/sis/exams' ? { data: [exam({ status: 'published' })] } : { data: [] }));
    const { unmount } = render(<RegistrarExams />);
    await screen.findByText(/Published ·/);
    expect(screen.queryByRole('button', { name: 'Take back results' })).toBeNull();
    unmount();
    auth.user.role = 'admin';
    render(<RegistrarExams />);
    expect(await screen.findByRole('button', { name: 'Take back results' })).toBeTruthy();
  });

  it('suggests promotion from results and moves the class', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/exams') return { data: [exam({ status: 'locked' })] };
      if (path === '/api/sis/classes') return { data: [{ _id: 'c1', label: '9-A', academicYear: '2026-27', classLevel: '9', section: 'A' }] };
      if (path === '/api/sis/classes/c1/assessments') return { data: { class: { _id: 'c1', label: '9-A', academicYear: '2026-27' }, areas: [], domains: [], levels: [], rows: [] } };
      if (path === '/api/sis/classes/c1/promotion')
        return {
          data: {
            class: { _id: 'c1', label: '9-A', academicYear: '2026-27' },
            nextYear: '2027-28',
            rows: [
              { student: asha, percent: 90, grade: 'A2', result: 'pass', failedSubjects: 0, attendance: 95, suggested: 'promoted', toClass: '10', toSection: 'A', done: null },
              { student: bilal, percent: 20, grade: 'E', result: 'needs_improvement', failedSubjects: 4, attendance: 60, suggested: 'detained', toClass: '9', toSection: 'A', done: null },
            ],
          },
        };
      return { data: [] };
    });
    post.mockResolvedValue({ data: { moved: 2 } });
    render(<RegistrarExams />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Results and promotion' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Promotion' }));
    expect((await screen.findByLabelText('Decision for Bilal') as HTMLSelectElement).value).toBe('detained');
    fireEvent.change(screen.getByLabelText('Decision for Bilal'), { target: { value: 'compartment' } });
    fireEvent.change(screen.getByLabelText('Next class for Bilal'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move 2 students to 2027-28' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/api/sis/classes/c1/promotion', {
        moves: [
          expect.objectContaining({ studentId: 's1', result: 'promoted', toClass: '10' }),
          expect.objectContaining({ studentId: 's2', result: 'compartment', toClass: '10' }),
        ],
      })
    );
    expect(await screen.findByText('2 students moved to 2027-28.')).toBeTruthy();
  });
});

describe('Teacher mark sheets', () => {
  beforeEach(() => {
    auth.user.role = 'teacher';
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/exams/my-sheets') return { data: [{ examId: 'e1', examName: 'Half-yearly', status: 'marks_open', classSubjectId: 'cs1', subject: 'Mathematics', classLabel: '9-A', entered: 1, studentCount: 2 }] };
      if (path === '/api/sis/exams') return { data: [exam({ status: 'marks_open' })] };
      if (path === '/api/sis/attendance/my-classes') return { data: [{ _id: 'c1', label: '9-A', academicYear: '2026-27', isClassTeacher: true, markedToday: false }] };
      if (path === '/api/sis/exams/e1/marks/cs1') return { data: sheet() };
      if (path === '/api/sis/classes/c1/assessments')
        return { data: { class: { _id: 'c1', label: '9-A', academicYear: '2026-27' }, areas: ['Work Education'], domains: ['Cognitive development'], levels: ['beginner', 'progressing', 'proficient', 'advanced'], rows: [{ student: asha, record: null }] } };
      return { data: [] };
    });
  });

  it('enters marks, blocks marks over the maximum, and saves', async () => {
    render(<TeacherExams />);
    expect(await screen.findByRole('tab', { name: 'Mark sheets (1 to finish)' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Enter marks' }));
    const theory = await screen.findByLabelText('Theory for Bilal');
    fireEvent.change(theory, { target: { value: '95' } });
    expect(screen.getByText('1 mark is above the maximum or not a number.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save marks' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(theory, { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('Internal for Bilal'), { target: { value: '15' } });
    expect(screen.getByText('75')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Absent: Asha'));
    fireEvent.click(screen.getByRole('button', { name: 'Save marks' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const [path, body] = put.mock.calls[0];
    expect(path).toBe('/api/sis/exams/e1/marks/cs1');
    expect(body.rows).toEqual([
      { studentId: 's1', absent: true, remark: '', marks: { theory: '70' } },
      { studentId: 's2', absent: false, remark: '', marks: { theory: '60', internal: '15' } },
    ]);
    expect(await screen.findByText('Saved marks for 2 students.')).toBeTruthy();
  });

  it('shows a closed sheet read-only', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/exams/my-sheets') return { data: [{ examId: 'e1', examName: 'Half-yearly', status: 'locked', classSubjectId: 'cs1', subject: 'Mathematics', classLabel: '9-A', entered: 2, studentCount: 2 }] };
      if (path === '/api/sis/exams/e1/marks/cs1') return { data: sheet(false) };
      return { data: [] };
    });
    render(<TeacherExams />);
    fireEvent.click(await screen.findByRole('button', { name: 'View' }));
    expect(await screen.findByText('Marks entry is closed, so this sheet is read-only.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save marks' })).toBeNull();
    expect((screen.getByLabelText('Theory for Asha') as HTMLInputElement).disabled).toBe(true);
  });

  it('lets the class teacher fill in co-scholastic and holistic records', async () => {
    render(<TeacherExams />);
    fireEvent.click(await screen.findByRole('tab', { name: 'My class' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Fill in' }));
    fireEvent.change(screen.getByLabelText('Work Education'), { target: { value: 'A' } });
    fireEvent.change(screen.getByLabelText('Cognitive development'), { target: { value: 'proficient' } });
    fireEvent.change(screen.getByLabelText('Class teacher’s remarks'), { target: { value: 'Curious.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Asha' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith(
        '/api/sis/students/s1/assessment',
        expect.objectContaining({ academicYear: '2026-27', term: 'Term 1', coScholastic: { 'Work Education': 'A' }, holistic: { 'Cognitive development': 'proficient' }, teacherRemarks: 'Curious.', heightCm: null }),
        expect.anything()
      )
    );
  });
});

describe('Report card', () => {
  it('prints CBSE grades, co-scholastic areas and the result', () => {
    render(<ReportCardView card={card()} />);
    expect(screen.getByText('Report Card · 2026-27')).toBeTruthy();
    const maths = screen.getByText('Mathematics').closest('tr')!;
    expect(within(maths).getAllByText('A2')).toHaveLength(2);
    expect(within(screen.getByText('English').closest('tr')!).getByText('AB')).toBeTruthy();
    expect(screen.getByText(/Compartment/)).toBeTruthy();
    expect(screen.getByText('Work Education').closest('tr')!.textContent).toContain('A');
    expect(screen.getByText('Principal (R. Iyer)')).toBeTruthy();
  });

  it('shows division for state boards and holistic levels for the NEP card', () => {
    const { unmount } = render(<ReportCardView card={card({ format: 'state' })} />);
    expect(screen.getByText('Progress Report · 2026-27')).toBeTruthy();
    expect(screen.getByText('Second division')).toBeTruthy();
    expect(screen.getByText('Fail')).toBeTruthy();
    unmount();
    render(<ReportCardView card={card({ format: 'hpc' })} />);
    expect(screen.getByText('Holistic Progress Card · 2026-27')).toBeTruthy();
    const row = screen.getByText('Cognitive development').closest('tr')!;
    expect(row.querySelectorAll('td')[3].textContent).toBe('●');
    expect(screen.getByText('Puzzles')).toBeTruthy();
  });
});

describe('Parent report card', () => {
  const child = { _id: 's1', firstName: 'Asha', classLevel: '9', section: 'A', relationship: 'mother' };
  const parentGet = (rc: () => Promise<unknown>) =>
    get.mockImplementation(async (path: string) => {
      if (path === '/api/parent/children') return { data: { guardian: { firstName: 'Mom' }, children: [child] } };
      if (path === '/api/parent/children/s1/report-card') return rc();
      if (path === '/api/parent/children/s1/date-sheet') return { data: [{ _id: 'e2', name: 'Annual', term: 'Term 2', papers: [{ classLevel: '9', subject: 'Science', date: '2999-03-01', start: '09:00', end: '12:00' }] }] };
      return { data: [] };
    });

  it('shows the published card and upcoming exams', async () => {
    auth.user.role = 'parent';
    parentGet(async () => ({ data: card() }));
    render(<ParentHome />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole('tab', { name: 'Report card' }));
    expect(await screen.findByText('Report Card · 2026-27')).toBeTruthy();
    expect(screen.getByText(/Science \(Annual\)/)).toBeTruthy();
  });

  it('explains a fee hold instead of the card', async () => {
    auth.user.role = 'parent';
    parentGet(async () => Promise.reject({ response: { status: 423, data: { code: 'FEE_HOLD', message: 'The report card is held by the school office. Please contact the office.' } } }));
    render(<ParentHome />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole('tab', { name: 'Report card' }));
    expect(await screen.findByText('The report card is held by the school office. Please contact the office.')).toBeTruthy();
    expect(screen.queryByText('Report Card · 2026-27')).toBeNull();
  });
});
