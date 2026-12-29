import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';

export const CATEGORY_LABEL: Record<string, string> = {
  major: 'Major',
  minor: 'Minor',
  mdc: 'Multidisciplinary',
  aec: 'Ability enhancement',
  sec: 'Skill enhancement',
  vac: 'Value added',
  internship: 'Internship',
  research: 'Research project',
  core: 'Core (CBCS)',
  dse: 'Discipline elective (CBCS)',
  ge: 'Generic elective (CBCS)',
  aecc: 'AECC (CBCS)',
  other: 'Other',
};
export const CATEGORIES = Object.keys(CATEGORY_LABEL);

export type Course = {
  _id: string;
  courseCode: string;
  title: string;
  credits: number;
  category: string;
  semester: number;
  ltp?: { lecture: number; tutorial: number; practical: number };
  internalMax: number;
  externalMax: number;
  prerequisites: { courseCode: string; minGrade?: string }[];
  isActive?: boolean;
};

export type Pool = { _id?: string; name: string; semester: number; category: string; courseCodes: string[]; minPick: number; maxPick: number; picked?: number };
export type Structure = {
  framework: 'nep' | 'cbcs' | 'other';
  semesters: number;
  minCreditsPerSemester: number;
  maxCreditsPerSemester: number;
  requirements: { category: string; minCredits: number }[];
  pools: Pool[];
  compulsory: { semester: number; courseCode: string }[];
  exits: { afterSemester: number; credits: number; award: string }[];
  passInternalPercent: number;
  passExternalPercent: number;
  passTotalPercent: number;
  /** Most failed courses a student may carry into the next semester; null means any number. */
  maxBacklogsToMoveUp?: number | null;
  reexamGradeCap: string;
  scale: { min: number; grade: string; point: number }[];
};
export type Program = { _id: string; code: string; name: string; level: string; hasStructure: boolean; semesters: number };
export type Term = { _id: string; name: string; code?: string; enrollmentOpenDate?: string; enrollmentCloseDate?: string; startDate?: string; endDate?: string; status?: string };

export type RegCourse = { courseCode: string; title: string; credits: number; category: string; poolName: string; status: 'registered' | 'dropped'; override?: string };
export type Registration = { _id: string; status: 'draft' | 'submitted' | 'approved'; semester: number; courses: RegCourse[] };
export type RegistrationView = {
  student: { _id: string; firstName: string; lastName?: string; admissionNumber: string; semester: number };
  term: { _id: string; name: string };
  window: { opens: string | null; closes: string | null; open: boolean };
  registration: Registration | null;
  credits: number;
  limits: { min: number; max: number };
  compulsory: string[];
  pools: Pool[];
  courses: Course[];
};
export type ChangeResult = { registration: Registration; credits: number; problems: { courseCode: string; code: string; message: string }[] };

export type UniExamStatus = 'draft' | 'forms_open' | 'forms_closed' | 'marks_open' | 'published';
export const UNI_STATUS_LABEL: Record<UniExamStatus, string> = {
  draft: 'Draft',
  forms_open: 'Forms open',
  forms_closed: 'Forms closed',
  marks_open: 'Marks entry',
  published: 'Results published',
};
export const UNI_NEXT: Record<UniExamStatus, { to: UniExamStatus; label: string }[]> = {
  draft: [{ to: 'forms_open', label: 'Open exam forms' }],
  forms_open: [{ to: 'forms_closed', label: 'Close forms' }],
  forms_closed: [{ to: 'marks_open', label: 'Open marks entry' }, { to: 'forms_open', label: 'Reopen forms' }],
  marks_open: [{ to: 'published', label: 'Publish results' }, { to: 'forms_closed', label: 'Close marks entry' }],
  published: [{ to: 'marks_open', label: 'Take back results' }],
};
export type UniPaper = { courseCode: string; date: string; session: 'FN' | 'AN'; start?: string; end?: string };
export type Room = { name: string; capacity: number; columns: number };
export type UniExam = {
  _id: string;
  name: string;
  termId: string;
  kind: 'regular' | 'supplementary';
  fee: number;
  feePerBacklog: number;
  minAttendance: number;
  formOpens?: string | null;
  formCloses?: string | null;
  papers: UniPaper[];
  rooms: Room[];
  status: UniExamStatus;
};
export type FormCourse = { courseCode: string; title: string; credits: number; backlog: boolean };
export type ExamForm = {
  _id: string;
  examId: string;
  studentId: string;
  semester: number;
  courses: FormCourse[];
  fee: number;
  feePaid: boolean;
  feeReference?: string;
  attendancePercent: number | null;
  condoned: boolean;
  condoneReason?: string;
  status: 'submitted' | 'approved' | 'rejected';
  rejectReason?: string;
  hallTicketNumber?: string;
  shortage?: boolean;
  student?: { _id: string; firstName: string; lastName?: string; admissionNumber: string } | null;
};
export type FormPreview = {
  exam: { _id: string; name: string; kind: string; status: UniExamStatus; minAttendance: number };
  student: { _id: string; name: string; admissionNumber: string; semester: number };
  courses: FormCourse[];
  fee: number;
  attendancePercent: number | null;
  shortage: boolean;
  form: ExamForm | null;
};
export type HallTicket = {
  school: { name: string; address?: string; logo?: string; principalName?: string };
  exam: { name: string; kind: string };
  hallTicketNumber: string;
  verifyCode: string;
  student: { name: string; admissionNumber: string; universityEnrollmentNumber: string; semester: number; program: string };
  papers: { courseCode: string; title: string; date: string; session: string; start?: string; end?: string; room: string; seat: number | null }[];
};
export type SeatingSlot = { date: string; session: string; candidates: number; rooms: { room: string; columns: number; seats: { seat: number; admissionNumber: string; courseCode: string }[] }[] };
export type MarksRow = { student: { _id: string; firstName: string; lastName?: string; admissionNumber: string }; internal: number | null; external: number | null; absent: boolean; moderation: number; total: number | null; grade: string; passed: boolean | null; attempt: number | null };
export type MarksSheet = { exam: { _id: string; name: string; status: UniExamStatus; kind: string }; course: { courseCode: string; title: string; credits: number; internalMax: number; externalMax: number }; editable: boolean; rows: MarksRow[] };
export type ExamResults = { exam: UniExam; courses: { courseCode: string; title: string; candidates?: number; entered: number; passed: number; failed: number; absent: number }[] };
export type ResultRow = { courseCode: string; title: string; credits: number; internal: number | null; external: number | null; moderation: number; total: number | null; grade: string; gradePoint: number | null; passed: boolean | null; attempt: number; isLatest: boolean; exam: string };
export type StudentResults = { student: { _id: string; name: string; admissionNumber: string }; semesters: { semester: number; sgpa: number | null; credits: number; rows: ResultRow[] }[]; cgpa: number | null; creditsEarned: number; backlogs: string[] };
export type Audit = {
  student: { _id: string; firstName: string; lastName?: string; semester: number };
  framework: string | null;
  totalEarned: number;
  programTotal: number;
  requirements: { category: string; required: number; earned: number; remaining: number }[];
  exits: { afterSemester: number; credits: number; award: string; reached: boolean }[];
  cgpa: number | null;
  whatIfCgpa: number | null;
  backlogs: { courseCode: string; title: string; credits: number; grade: string }[];
  courses: { courseCode: string; title: string; credits: number; category: string; grade: string; passed: boolean | null; hypothetical: boolean }[];
  complete: boolean;
};
export type FileExport = { columns: string[]; rows: (string | number)[][]; missingApaar?: string[]; uploadedAt?: string | null; uploadEnabled?: boolean };
export type CollegeMe = { studentId: string; name: string; semester: number; program?: { code: string; name: string } | null; terms: Term[]; exams: UniExam[]; forms: { _id: string; examId: string; status: string; hallTicketNumber?: string }[] };

async function put<T>(path: string, body: unknown) {
  const res = await axios.put(registrarUrl(path), body, { headers: registrarAuthHeaders() });
  return res.data as T;
}

const b = '/api/sis/college';
export const collegeApi = {
  me: () => registrarGet<{ data: CollegeMe }>(`${b}/me`),
  myCourses: () => registrarGet<{ data: (Course & { termIds: string[]; examIds: string[] })[] }>(`${b}/my-courses`),
  terms: () => registrarGet<{ data: Term[] }>('/api/academic-structure/terms'),
  catalog: (params: { category?: string; semester?: string; q?: string; includeInactive?: string } = {}) => registrarGet<{ data: Course[] }>(`${b}/catalog`, params),
  createCourse: (body: Partial<Course>) => registrarPost<{ data: Course }>(`${b}/catalog`, body),
  updateCourse: (id: string, body: Partial<Course>) => registrarPatch<{ data: Course }>(`${b}/catalog/${id}`, body),
  programs: () => registrarGet<{ data: Program[] }>(`${b}/programs`),
  structure: (programId: string) => registrarGet<{ data: { program: Program; structure: Structure } }>(`${b}/programs/${programId}/structure`),
  saveStructure: (programId: string, body: Partial<Structure>) => put<{ data: Structure }>(`${b}/programs/${programId}/structure`, body),
  registration: (studentId: string, termId: string) => registrarGet<{ data: RegistrationView }>(`${b}/students/${studentId}/terms/${termId}/registration`),
  change: (studentId: string, termId: string, body: { add?: string[]; drop?: string[]; override?: string }) =>
    registrarPost<{ data: ChangeResult }>(`${b}/students/${studentId}/terms/${termId}/registration`, body),
  submit: (studentId: string, termId: string) => registrarPost<{ data: Registration }>(`${b}/students/${studentId}/terms/${termId}/registration/submit`),
  termRegistrations: (termId: string, status?: string) =>
    registrarGet<{ data: { rows: { _id: string; status: string; semester: number; credits: number; courses: string[]; notEnrolled?: { courseCode: string; reason: 'no_login' | 'no_section' | 'full' | 'removed' }[]; student: { _id: string; firstName: string; lastName?: string; admissionNumber: string } | null }[]; courseCounts: { courseCode: string; students: number }[] } }>(`${b}/terms/${termId}/registrations`, { status }),
  enroll: (id: string) => registrarPost(`${b}/registrations/${id}/enroll`),
  approve: (id: string) => registrarPost(`${b}/registrations/${id}/approve`),
  audit: (studentId: string, whatIf: { courseCode: string; grade: string }[] = []) => registrarPost<{ data: Audit }>(`${b}/students/${studentId}/audit`, { whatIf }),
  results: (studentId: string) => registrarGet<{ data: StudentResults }>(`${b}/students/${studentId}/results`),
  exams: (termId?: string) => registrarGet<{ data: UniExam[] }>(`${b}/exams`, { termId }),
  createExam: (body: Partial<UniExam>) => registrarPost<{ data: UniExam }>(`${b}/exams`, body),
  updateExam: (id: string, body: Partial<UniExam>) => registrarPatch<{ data: UniExam }>(`${b}/exams/${id}`, body),
  setStatus: (id: string, status: UniExamStatus) => registrarPost<{ data: UniExam }>(`${b}/exams/${id}/status`, { status }),
  forms: (id: string, status?: string) => registrarGet<{ data: ExamForm[] }>(`${b}/exams/${id}/forms`, { status }),
  formPreview: (id: string, studentId: string) => registrarGet<{ data: FormPreview }>(`${b}/exams/${id}/students/${studentId}/form`),
  submitForm: (id: string, studentId: string) => registrarPost<{ data: ExamForm }>(`${b}/exams/${id}/students/${studentId}/form`),
  decide: (formId: string, body: Record<string, unknown>) => registrarPost<{ data: ExamForm }>(`${b}/forms/${formId}/decide`, body),
  hallTicket: (formId: string) => registrarGet<{ data: HallTicket }>(`${b}/forms/${formId}/hall-ticket`),
  seating: (id: string) => registrarPost<{ data: SeatingSlot[] }>(`${b}/exams/${id}/seating`),
  marks: (id: string, code: string) => registrarGet<{ data: MarksSheet }>(`${b}/exams/${id}/marks/${encodeURIComponent(code)}`),
  saveMarks: (id: string, code: string, rows: { studentId: string; internal: number | string | null; external: number | string | null; absent: boolean }[]) =>
    put<{ data: MarksSheet }>(`${b}/exams/${id}/marks/${encodeURIComponent(code)}`, { rows }),
  moderate: (id: string, body: { courseCode?: string; marks: number }) => registrarPost<{ data: { lifted: number } }>(`${b}/exams/${id}/moderate`, body),
  examResults: (id: string) => registrarGet<{ data: ExamResults }>(`${b}/exams/${id}/results`),
  abc: (id: string) => registrarGet<{ data: FileExport }>(`${b}/exams/${id}/abc`),
  abcUploaded: (id: string) => registrarPost<{ data: { marked: number } }>(`${b}/exams/${id}/abc/uploaded`),
  nad: (id: string) => registrarGet<{ data: FileExport }>(`${b}/exams/${id}/nad`),
};

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const shortDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
