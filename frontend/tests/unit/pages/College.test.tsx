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
vi.mock('axios', () => ({ default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
const auth = { user: { role: 'registrar' }, logout: vi.fn() };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

import axios from 'axios';
import { registrarGet, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarCollege } from '@/pages/registrar/RegistrarCollege';
import { CourseChoice } from '@/pages/college/CourseChoice';
import { CollegeMarkSheet } from '@/pages/college/CollegeMarkSheet';
import { DegreeAudit } from '@/pages/college/DegreeAudit';
import { HallTicketView } from '@/pages/college/HallTicketView';
import { MyCollege } from '@/pages/college/MyCollege';
import type { Audit, FormPreview, HallTicket, MarksSheet, RegistrationView, UniExam } from '@/pages/registrar/collegeApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const axPut = (axios as unknown as { put: ReturnType<typeof vi.fn> }).put;

const course = (code: string, over = {}) => ({ _id: `c-${code}`, courseCode: code, title: `${code} title`, credits: 4, category: 'major', semester: 1, internalMax: 30, externalMax: 70, prerequisites: [], ...over });
const regView = (over: Partial<RegistrationView> = {}): RegistrationView => ({
  student: { _id: 's1', firstName: 'Asha', lastName: 'Rao', admissionNumber: 'S-1', semester: 1 },
  term: { _id: 't1', name: 'Sem 1 2026' },
  window: { opens: null, closes: '2026-12-31T00:00:00Z', open: true },
  registration: null,
  credits: 0,
  limits: { min: 16, max: 24 },
  compulsory: ['PHY101'],
  pools: [{ name: 'Minor pool', semester: 1, category: 'minor', courseCodes: ['ECO101'], minPick: 1, maxPick: 1, picked: 0 }],
  courses: [course('PHY101'), course('ECO101', { category: 'minor' }), course('PHY201', { prerequisites: [{ courseCode: 'PHY101', minGrade: 'C' }] })] as RegistrationView['courses'],
  ...over,
});
const exam = (over: Partial<UniExam> = {}): UniExam => ({ _id: 'e1', name: 'End sem Dec 2026', termId: 't1', kind: 'regular', fee: 50000, feePerBacklog: 20000, minAttendance: 75, papers: [{ courseCode: 'PHY101', date: '2026-12-20', session: 'FN' }], rooms: [], status: 'forms_open', ...over });
const ticket: HallTicket = {
  school: { name: 'Sunrise College' },
  exam: { name: 'End sem Dec 2026', kind: 'regular' },
  hallTicketNumber: 'HT-2627-0001',
  verifyCode: 'abc123',
  student: { name: 'Asha Rao', admissionNumber: 'S-1', universityEnrollmentNumber: 'U-99', semester: 1, program: 'B.Sc. Physics' },
  papers: [{ courseCode: 'PHY101', title: 'Mechanics', date: '2026-12-20', session: 'FN', start: '10:00', end: '13:00', room: 'R1', seat: 7 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.user.role = 'registrar';
});

describe('Course choice', () => {
  it('shows rules, adds a course, lists rule problems and sends for approval', async () => {
    const withPhy = regView({ credits: 4, registration: { _id: 'r1', status: 'draft', semester: 1, courses: [{ courseCode: 'PHY101', title: 'x', credits: 4, category: 'major', poolName: '', status: 'registered' }] } });
    get.mockResolvedValueOnce({ data: regView() }).mockResolvedValue({ data: withPhy });
    post.mockImplementation(async (path: string) => {
      if (path.endsWith('/submit')) return { data: {} };
      return { data: { registration: withPhy.registration, credits: 4, problems: [{ courseCode: 'PHY201', code: 'PREREQ_NOT_MET', message: 'PHY201 needs PHY101 (C or better).' }] } };
    });
    render(<CourseChoice studentId="s1" termId="t1" />);
    expect(await screen.findByText('Minor pool: choose 1 (0 chosen)')).toBeTruthy();
    expect(screen.getByText('compulsory')).toBeTruthy();
    expect(screen.getByText('PHY101 (C+)')).toBeTruthy();
    expect(screen.queryByLabelText(/Reason to go past a rule/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add PHY101' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/college/students/s1/terms/t1/registration', { add: ['PHY101'], override: undefined }));
    expect(await screen.findByText('PHY201 needs PHY101 (C or better).')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Send for approval' }));
    expect(await screen.findByText('Sent for approval.')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/api/sis/college/students/s1/terms/t1/registration/submit');
  });

  it('lets the office give an override reason', async () => {
    get.mockResolvedValue({ data: regView() });
    post.mockResolvedValue({ data: { registration: null, credits: 4, problems: [] } });
    render(<CourseChoice studentId="s1" termId="t1" office />);
    fireEvent.change(await screen.findByLabelText(/Reason to go past a rule/), { target: { value: 'HoD approved' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add PHY201' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/college/students/s1/terms/t1/registration', { add: ['PHY201'], override: 'HoD approved' }));
  });

  it('hides add and drop from a student once approved', async () => {
    get.mockResolvedValue({ data: regView({ registration: { _id: 'r1', status: 'approved', semester: 1, courses: [] } }) });
    render(<CourseChoice studentId="s1" termId="t1" />);
    expect(await screen.findByText('Approved')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Add / })).toBeNull();
  });
});

describe('University marks sheet', () => {
  const sheet = (over: Partial<MarksSheet> = {}): MarksSheet => ({
    exam: { _id: 'e1', name: 'End sem', status: 'marks_open', kind: 'regular' },
    course: { courseCode: 'PHY101', title: 'Mechanics', credits: 4, internalMax: 30, externalMax: 70 },
    editable: true,
    rows: [{ student: { _id: 's1', firstName: 'Asha', lastName: 'Rao', admissionNumber: 'S-1' }, internal: null, external: null, absent: false, moderation: 0, total: null, grade: '', passed: null, attempt: null }],
    ...over,
  });

  it('blocks out-of-range marks and saves valid ones', async () => {
    get.mockResolvedValue({ data: sheet() });
    axPut.mockResolvedValue({ data: { data: sheet({ rows: [{ ...sheet().rows[0], internal: 25, external: 50, total: 75, grade: 'A' }] }) } });
    render(<CollegeMarkSheet examId="e1" courseCode="PHY101" />);
    fireEvent.change(await screen.findByLabelText('Internal for Asha Rao'), { target: { value: '35' } });
    expect(screen.getByText('1 mark is out of range.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save marks' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Internal for Asha Rao'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('External for Asha Rao'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save marks' }));
    await waitFor(() => expect(axPut).toHaveBeenCalledWith('/api/sis/college/exams/e1/marks/PHY101', { rows: [{ studentId: 's1', internal: '25', external: '50', absent: false }] }, { headers: {} }));
    expect(await screen.findByText('Saved 1 student.')).toBeTruthy();
    expect(screen.getByText('A')).toBeTruthy();
  });

  it('is read-only when marks entry is closed', async () => {
    get.mockResolvedValue({ data: sheet({ editable: false, exam: { _id: 'e1', name: 'End sem', status: 'published', kind: 'regular' } }) });
    render(<CollegeMarkSheet examId="e1" courseCode="PHY101" />);
    expect(await screen.findByText('Marks entry is not open, so this sheet is read-only.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save marks' })).toBeNull();
    expect((screen.getByLabelText('Internal for Asha Rao') as HTMLInputElement).disabled).toBe(true);
  });
});

describe('Degree audit', () => {
  const audit = (over: Partial<Audit> = {}): Audit => ({
    student: { _id: 's1', firstName: 'Asha', semester: 2 },
    framework: 'nep',
    totalEarned: 40,
    programTotal: 160,
    requirements: [{ category: 'major', required: 80, earned: 32, remaining: 48 }, { category: 'aec', required: 8, earned: 8, remaining: 0 }],
    exits: [{ afterSemester: 2, credits: 40, award: 'UG Certificate', reached: true }],
    cgpa: 7.5,
    whatIfCgpa: null,
    backlogs: [{ courseCode: 'MAT101', title: 'Calculus', credits: 4, grade: 'F' }],
    courses: [],
    complete: false,
    ...over,
  });

  it('shows needs, exits and backlogs, and reruns with a what-if plan', async () => {
    post.mockResolvedValueOnce({ data: audit() }).mockResolvedValueOnce({ data: audit({ whatIfCgpa: 7.9 }) });
    render(<DegreeAudit studentId="s1" />);
    expect(await screen.findByText('UG Certificate (40 credits) ✓')).toBeTruthy();
    expect(screen.getByText('Backlogs: MAT101')).toBeTruthy();
    expect(screen.getByText('Done')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Course code'), { target: { value: 'phy201' } });
    fireEvent.change(screen.getByLabelText('Expected grade'), { target: { value: 'A+' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to plan' }));
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/sis/college/students/s1/audit', { whatIf: [{ courseCode: 'PHY201', grade: 'A+' }] }));
    expect(await screen.findByText(/with your plan: CGPA 7.9/)).toBeTruthy();
  });
});

describe('Hall ticket', () => {
  it('prints each paper with its room and seat', () => {
    render(<HallTicketView ticket={ticket} />);
    expect(screen.getByText('HT-2627-0001')).toBeTruthy();
    expect(screen.getByText('U-99')).toBeTruthy();
    expect(screen.getByText('Morning 10:00–13:00')).toBeTruthy();
    expect(screen.getByText('R1')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByLabelText('Hall ticket code')).toBeTruthy();
  });
});

describe('My college (student)', () => {
  const me = { studentId: 's1', name: 'Asha Rao', semester: 1, terms: [{ _id: 't1', name: 'Sem 1 2026' }], exams: [exam()], forms: [] };
  const preview = (over: Partial<FormPreview> = {}): FormPreview => ({
    exam: { _id: 'e1', name: 'End sem Dec 2026', kind: 'regular', status: 'forms_open', minAttendance: 75 },
    student: { _id: 's1', name: 'Asha Rao', admissionNumber: 'S-1', semester: 1 },
    courses: [{ courseCode: 'PHY101', title: 'Mechanics', credits: 4, backlog: false }, { courseCode: 'MAT101', title: 'Calculus', credits: 4, backlog: true }],
    fee: 70000,
    attendancePercent: 70,
    shortage: true,
    form: null,
    ...over,
  });

  it('fills the exam form, then opens the hall ticket once approved', async () => {
    let p = preview();
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/college/me') return { data: me };
      if (path.endsWith('/registration')) return { data: regView() };
      if (path === '/api/sis/college/exams/e1/students/s1/form') return { data: p };
      if (path === '/api/sis/college/forms/f1/hall-ticket') return { data: ticket };
      return { data: [] };
    });
    post.mockImplementation(async () => {
      p = preview({ form: { _id: 'f1', examId: 'e1', studentId: 's1', semester: 1, courses: [], fee: 70000, feePaid: true, attendancePercent: 70, condoned: true, status: 'approved', hallTicketNumber: 'HT-2627-0001' } });
      return { data: {} };
    });
    render(<MyCollege />);
    expect(await screen.findByText('Asha Rao · semester 1')).toBeTruthy();
    expect(await screen.findByText('Minor pool: choose 1 (0 chosen)')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Exams' }));
    expect(await screen.findByText(/MAT101 \(backlog\)/)).toBeTruthy();
    expect(screen.getByText(/₹700/)).toBeTruthy();
    expect(screen.getByText(/attendance is below 75%/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fill exam form' }));
    expect(await screen.findByText('Exam form sent for End sem Dec 2026.')).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/api/sis/college/exams/e1/students/s1/form');
    fireEvent.click(await screen.findByRole('button', { name: 'Hall ticket' }));
    expect(await screen.findByLabelText('Hall ticket')).toBeTruthy();
    expect(screen.getByText('B.Sc. Physics')).toBeTruthy();
  });
});

describe('College office desk', () => {
  const renderDesk = () =>
    render(
      <MemoryRouter>
        <RegistrarCollege />
      </MemoryRouter>
    );

  it('adds a course with credits, type and prerequisites', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/api/academic-structure/terms') return { data: [{ _id: 't1', name: 'Sem 1 2026' }] };
      if (path === '/api/sis/college/catalog') return { data: [course('PHY101', { ltp: { lecture: 3, tutorial: 1, practical: 0 } })] };
      return { data: [] };
    });
    post.mockResolvedValue({ data: course('PHY201') });
    renderDesk();
    expect(await screen.findByText('3-1-0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New course' }));
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'PHY201' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Waves' } });
    fireEvent.change(screen.getByLabelText(/^Needs/), { target: { value: 'phy101:C' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save course' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/api/sis/college/catalog',
        expect.objectContaining({ courseCode: 'PHY201', title: 'Waves', credits: 4, category: 'major', internalMax: 30, externalMax: 70, prerequisites: [{ courseCode: 'PHY101', minGrade: 'C' }] })
      )
    );
  });

  it('marks a fee paid and approves an exam form, and only an admin can take back results', async () => {
    let forms = [{ _id: 'f1', examId: 'e1', studentId: 's1', semester: 1, courses: [{ courseCode: 'PHY101', title: 'M', credits: 4, backlog: false }], fee: 50000, feePaid: false, attendancePercent: 90, condoned: false, status: 'submitted', shortage: false, student: { _id: 's1', firstName: 'Asha', lastName: 'Rao', admissionNumber: 'S-1' } }];
    get.mockImplementation(async (path: string) => {
      if (path === '/api/academic-structure/terms') return { data: [] };
      if (path === '/api/sis/college/exams') return { data: [exam()] };
      if (path === '/api/sis/college/exams/e1/forms') return { data: forms };
      return { data: [] };
    });
    post.mockImplementation(async (_path: string, body: { feePaid?: boolean }) => {
      if (body?.feePaid) forms = [{ ...forms[0], feePaid: true }];
      return { data: {} };
    });
    renderDesk();
    fireEvent.click(screen.getByRole('tab', { name: 'University exams' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open End sem Dec 2026' }));
    expect(await screen.findByText(/fee ₹500 \+ ₹200 a backlog/)).toBeTruthy();
    fireEvent.click(await screen.findByLabelText('Fee paid: Asha Rao'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/college/forms/f1/decide', { feePaid: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve S-1' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/college/forms/f1/decide', { status: 'approved' }));
  });

  it('lists approved courses a student is not in yet, and tries again', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/api/academic-structure/terms') return { data: [{ _id: 't1', name: 'Odd 2026' }] };
      if (path === '/api/sis/college/terms/t1/registrations')
        return { data: { courseCounts: [], rows: [{ _id: 'r1', status: 'approved', semester: 1, credits: 8, courses: ['PHY101'], notEnrolled: [{ courseCode: 'PHY101', reason: 'full' }], student: { _id: 's1', firstName: 'Asha', admissionNumber: 'S-1' } }] } };
      return { data: [] };
    });
    renderDesk();
    fireEvent.click(screen.getByRole('tab', { name: 'Course choice' }));
    expect(await screen.findByText('Not in PHY101: every section is full')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again to enroll S-1' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/college/registrations/r1/enroll'));
  });

  it('hides "Take back results" from office staff', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/college/exams') return { data: [exam({ status: 'published' })] };
      return { data: [] };
    });
    renderDesk();
    fireEvent.click(screen.getByRole('tab', { name: 'University exams' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open End sem Dec 2026' }));
    expect(await screen.findByText(/Results published · fee/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Take back results' })).toBeNull();
  });

  it('shows "Take back results" to the school admin', async () => {
    auth.user.role = 'admin';
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/college/exams') return { data: [exam({ status: 'published' })] };
      return { data: [] };
    });
    renderDesk();
    fireEvent.click(screen.getByRole('tab', { name: 'University exams' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open End sem Dec 2026' }));
    expect(await screen.findByRole('button', { name: 'Take back results' })).toBeTruthy();
  });
});
