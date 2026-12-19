import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';
import type { StudentLite } from './attendanceApi';

export type ExamStatus = 'draft' | 'marks_open' | 'locked' | 'published';
export const EXAM_STATUS_LABEL: Record<ExamStatus, string> = {
  draft: 'Draft',
  marks_open: 'Marks entry open',
  locked: 'Locked',
  published: 'Published',
};
/** The next steps an exam can take, as the backend allows them. */
export const NEXT_STATUS: Record<ExamStatus, { to: ExamStatus; label: string }[]> = {
  draft: [{ to: 'marks_open', label: 'Open marks entry' }],
  marks_open: [
    { to: 'locked', label: 'Lock marks' },
    { to: 'draft', label: 'Back to draft' },
  ],
  locked: [
    { to: 'published', label: 'Publish results' },
    { to: 'marks_open', label: 'Reopen marks entry' },
  ],
  published: [{ to: 'locked', label: 'Take back results' }],
};

export type Component = { key?: string; label: string; maxMarks: number };
export type Paper = { _id?: string; classLevel: string; subject: string; date: string; start?: string; end?: string; room?: string };
export type Exam = {
  _id: string;
  academicYear: string;
  name: string;
  term: string;
  weight: number;
  classLevels: string[];
  components: Component[];
  papers: Paper[];
  status: ExamStatus;
};

export type MySheet = { examId: string; examName: string; status: ExamStatus; classSubjectId: string; subject: string; classLabel: string; entered: number; studentCount: number };
export type SheetRow = { student: StudentLite & { _id: string }; marks: Record<string, number>; absent: boolean; total: number | null; remark: string };
export type Sheet = { exam: { _id: string; name: string; status: ExamStatus; components: Required<Component>[] }; subject: string; classLabel: string; editable: boolean; rows: SheetRow[] };
export type Progress = { exam: Exam; rows: { classSubjectId: string; classLabel: string; subject: string; teacher: string; entered: number; students: number }[] };

export type Grade = { min: number; grade: string; point: number };
export type ExamSettings = {
  format: 'cbse' | 'state' | 'hpc';
  scale: Grade[];
  passPercent: number;
  compartmentSubjects: number;
  divisions?: { distinction: number; first: number; second: number };
  coScholasticAreas: string[];
  hpcDomains: string[];
  showRank: boolean;
  principalName: string;
  respectFeeHold: boolean;
};

export const HPC_LEVEL_LABEL: Record<string, string> = { beginner: 'Beginner', progressing: 'Progressing', proficient: 'Proficient', advanced: 'Advanced' };

export type Assessment = {
  term: string;
  coScholastic: Record<string, string>;
  holistic: Record<string, string>;
  teacherRemarks?: string;
  strengths?: string;
  interests?: string;
  selfReflection?: string;
  parentFeedback?: string;
  heightCm?: number | null;
  weightKg?: number | null;
};
export type ClassAssessments = {
  class: { _id: string; label: string; academicYear: string };
  areas: string[];
  domains: string[];
  levels: string[];
  rows: { student: StudentLite & { _id: string }; record: Assessment | null }[];
};

export type ResultKind = 'pass' | 'compartment' | 'needs_improvement' | null;
export const RESULT_LABEL: Record<string, string> = {
  pass: 'Pass',
  compartment: 'Compartment',
  needs_improvement: 'Needs improvement',
  promoted: 'Promoted',
  detained: 'Detained',
  graduated: 'Passed out',
};

export type ReportCard = {
  school: string;
  format: ExamSettings['format'];
  academicYear: string;
  student: StudentLite & { _id: string; dateOfBirth?: string; classLevel: string; section: string };
  terms: string[];
  exams: { _id: string; name: string; term: string; components: Required<Component>[]; status: ExamStatus }[];
  rows: {
    subject: string;
    terms: { term: string; percent: number | null; grade: string; cells: { examId: string; exam: string; marks: Record<string, number> | null; total: number | null; max: number; absent: boolean }[] }[];
    percent: number | null;
    grade: string;
    passed: boolean | null;
  }[];
  overall: { percent: number | null; grade: string; result: ResultKind; division: string; failedSubjects: number; rank: number | null };
  attendance: { percent: number | null; daysCounted: number; counts: Record<string, number> };
  assessments: Assessment[];
  areas: string[];
  domains: string[];
  scale: Grade[];
  passPercent: number;
  principalName: string;
  promotion: { result: string; toClass: string; toSection: string } | null;
};

export type ResultRow = { student: StudentLite & { _id: string }; percent: number | null; grade: string; result: ResultKind; failedSubjects: number; attendance: number | null };
export type Promotion = {
  class: { _id: string; label: string; academicYear: string };
  nextYear: string;
  rows: (ResultRow & { suggested: string; toClass: string; toSection: string; done: { result: string; toClass: string } | null })[];
};

export type DateSheet = { _id: string; name: string; term: string; papers: Paper[] }[];

async function put<T>(path: string, body: unknown) {
  const res = await axios.put(registrarUrl(path), body, { headers: registrarAuthHeaders() });
  return res.data as T;
}

export const examsApi = {
  settings: () => registrarGet<{ data: ExamSettings }>('/api/sis/exam-settings'),
  saveSettings: (body: Partial<ExamSettings>) => put<{ data: ExamSettings }>('/api/sis/exam-settings', body),
  list: (academicYear?: string) => registrarGet<{ data: Exam[] }>('/api/sis/exams', { academicYear }),
  create: (body: Partial<Exam>) => registrarPost<{ data: Exam }>('/api/sis/exams', body),
  update: (id: string, body: Partial<Exam>) => registrarPatch<{ data: Exam }>(`/api/sis/exams/${id}`, body),
  setStatus: (id: string, status: ExamStatus) => registrarPost<{ data: Exam }>(`/api/sis/exams/${id}/status`, { status }),
  progress: (id: string) => registrarGet<{ data: Progress }>(`/api/sis/exams/${id}/progress`),
  mySheets: (academicYear?: string) => registrarGet<{ data: MySheet[] }>('/api/sis/exams/my-sheets', { academicYear }),
  sheet: (examId: string, classSubjectId: string) => registrarGet<{ data: Sheet }>(`/api/sis/exams/${examId}/marks/${classSubjectId}`),
  saveSheet: (examId: string, classSubjectId: string, rows: { studentId: string; marks: Record<string, number | string>; absent: boolean; remark?: string }[]) =>
    put<{ data: Sheet }>(`/api/sis/exams/${examId}/marks/${classSubjectId}`, { rows }),
  classAssessments: (classId: string, term: string, academicYear?: string) =>
    registrarGet<{ data: ClassAssessments }>(`/api/sis/classes/${classId}/assessments`, { term, academicYear }),
  saveAssessment: (studentId: string, body: Partial<Assessment> & { academicYear: string; term: string }) => put(`/api/sis/students/${studentId}/assessment`, body),
  reportCard: (studentId: string, academicYear?: string) => registrarGet<{ data: ReportCard }>(`/api/sis/students/${studentId}/report-card`, { academicYear }),
  classResults: (classId: string) => registrarGet<{ data: { class: Promotion['class']; rows: ResultRow[] } }>(`/api/sis/classes/${classId}/results`),
  promotion: (classId: string) => registrarGet<{ data: Promotion }>(`/api/sis/classes/${classId}/promotion`),
  promote: (classId: string, moves: { studentId: string; result: string; toClass?: string; toSection?: string; percent?: number | null }[]) =>
    registrarPost<{ data: { moved: number } }>(`/api/sis/classes/${classId}/promotion`, { moves }),
};

export const fmtPct = (n: number | null | undefined) => (n === null || n === undefined ? '–' : `${n}%`);
export const fmtDate = (d?: string) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
