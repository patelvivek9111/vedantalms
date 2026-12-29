import { registrarGet, registrarPost } from './registrarApi';

type Person = { _id: string; firstName: string; middleName?: string; lastName?: string; admissionNumber: string };
export type SemesterChoice = 'up' | 'stay' | 'finish';

export type SemesterGroup = { programId: string; code: string; name: string; semester: number; waiting: number; decided: number; last: boolean };
export type SemesterEndOverview = {
  terms: { _id: string; name: string; endDate?: string | null }[];
  term: { _id: string; name: string; endDate?: string | null } | null;
  programmes: { _id: string; code: string; name: string; isActive: boolean; semesters: number }[];
  groups: SemesterGroup[];
  /** Enrolled students missing a programme or semester, so no group includes them. */
  unplaced: { _id: string; name: string; admissionNumber: string; classLevel?: string; programId?: string | null; semester: number }[];
  unplacedCount: number;
};

export type SemesterRow = {
  student: Person;
  sgpa: number | null;
  cgpa: number | null;
  creditsEarned: number;
  backlogs: string[];
  /** Rules that moving up or finishing would go past. */
  blockers: string[];
  notes: string[];
  /** Empty when staff should decide. */
  suggested: SemesterChoice | '';
};
export type SemesterDetail = {
  term: { _id: string; name: string };
  program: { _id: string; code: string; name: string };
  semester: number;
  semesters: number;
  last: boolean;
  waiting: SemesterRow[];
  decided: { student: Person; result: 'moved' | 'stayed' | 'completed'; toSemester: number; backlogs: string[]; reason: string }[];
};

export const studentName = (s: Person) => [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');

const b = '/api/sis/college';
export const semesterEndApi = {
  overview: (termId?: string) => registrarGet<{ data: SemesterEndOverview }>(`${b}/semester-end`, { termId }),
  group: (termId: string, programId: string, semester: number) => registrarGet<{ data: SemesterDetail }>(`${b}/semester-end/${termId}/${programId}/${semester}`),
  decide: (termId: string, programId: string, semester: number, body: { moves: { studentId: string; to: SemesterChoice }[]; reason?: string }) =>
    registrarPost<{ data: { moved: number } }>(`${b}/semester-end/${termId}/${programId}/${semester}`, body),
  undo: (termId: string, studentId: string) => registrarPost<{ data: { undone: boolean } }>(`${b}/semester-end/${termId}/students/${studentId}/undo`),
  place: (body: { studentIds: string[]; programId: string; semester: number; batch?: string }) => registrarPost<{ data: { placed: number } }>(`${b}/placements`, body),
};
