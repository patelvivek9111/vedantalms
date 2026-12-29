import type { Certificate } from './certificatesApi';
import { registrarGet, registrarPost } from './registrarApi';

export type YearEndClass = { _id: string; label: string; classLevel: string; waiting: number; decided: number; passesOut: boolean };
export type NextClass = { _id: string; label: string; classLevel: string; section: string };
export type FeePlanProgress = { _id: string; name: string; status: 'draft' | 'published'; classLevels: string[]; students: number; waiting: number };

export type YearEndOverview = {
  year: string;
  nextYear: string;
  years: string[];
  classes: YearEndClass[];
  nextClasses: NextClass[];
  noClass: { _id: string; name: string; label: string }[];
  waiting: number;
  plans: FeePlanProgress[];
};

type Person = { _id: string; firstName: string; middleName?: string; lastName?: string; admissionNumber: string; rollNumber?: string };

export type YearResult = {
  percent: number | null;
  /** Subjects below the pass mark. */
  failed: string[];
  /** What has no marks for this student although classmates have them. */
  missing: string[];
  flag: '' | 'missing' | 'failed' | 'supplementary';
  /** False in junior classes, where a failed year does not hold a child back. */
  canStayBack: boolean;
};

export type YearEndDetail = {
  class: { _id: string; label: string; classLevel: string; academicYear: string };
  /** The class above, null when this class passes out, empty when it cannot be worked out. */
  nextLevel: string | null;
  /** A next-year class id, "out", or empty when staff must choose. */
  suggested: string;
  /** exams, courses (signed-off course grades), or null when there are no results. */
  resultsFrom: 'exams' | 'courses' | null;
  /** Exams whose marks can still change. */
  openExams: string[];
  waiting: (Person & { result: YearResult | null; suggested: string })[];
  decided: { student: Person; percent: number | null; result: 'promoted' | 'detained' | 'compartment' | 'graduated'; to: string }[];
};

export type LeavingKind = 'alumni' | 'transferred';

export type LeavingSummary = {
  student: Person & { classLevel?: string; section?: string; status: string };
  due: number;
  booksOut: number | null;
  tc: { _id: string; number: string } | null;
  character: { _id: string; number: string } | null;
  suggested: LeavingKind;
};

export const yearEndApi = {
  overview: (year?: string) => registrarGet<{ data: YearEndOverview }>('/api/sis/year-end', { year }),
  copyClasses: (year: string) => registrarPost<{ data: { created: number; year: string } }>('/api/sis/year-end/classes', { year }),
  classDetail: (id: string) => registrarGet<{ data: YearEndDetail }>(`/api/sis/year-end/classes/${id}`),
  decide: (id: string, moves: { studentId: string; to: string }[], checked = false) => registrarPost<{ data: { moved: number } }>(`/api/sis/year-end/classes/${id}`, { moves, checked }),
  undo: (studentId: string, year: string) => registrarPost<{ data: { undone: boolean } }>(`/api/sis/year-end/students/${studentId}/undo`, { year }),
};

export const leavingApi = {
  get: (studentId: string) => registrarGet<{ data: LeavingSummary }>(`/api/sis/students/${studentId}/leaving`),
  preview: (studentId: string, body: Record<string, unknown>) => registrarPost<{ data: Certificate }>(`/api/sis/students/${studentId}/leaving/preview`, body),
  close: (studentId: string, body: Record<string, unknown>) =>
    registrarPost<{ data: { tc: Certificate; character: Certificate | null; characterError?: string } }>(`/api/sis/students/${studentId}/leaving`, body),
  askAccountant: (studentId: string) => registrarPost<{ data: { told: number } }>(`/api/sis/students/${studentId}/leaving/ask-accountant`, {}),
};

export const personName = (p: Pick<Person, 'firstName' | 'middleName' | 'lastName'>) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ');
