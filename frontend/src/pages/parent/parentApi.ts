import { registrarGet, registrarPost } from '../registrar/registrarApi';
import type { Attachment } from '../registrar/welfareApi';
import type { ChildTransport } from '../registrar/transportApi';
import type { ChildCampus } from '../registrar/campusApi';
import type { AttendanceStatus, Counts, LeaveRequest } from '../registrar/attendanceApi';
import type { BellSchedule } from '../registrar/timetableApi';

export type Child = {
  _id: string;
  firstName: string;
  middleName?: string;
  lastName?: string;
  admissionNumber?: string;
  rollNumber?: string;
  classLabel: string;
  status: string;
  relationship: string;
  todayStatus: AttendanceStatus | null;
  /** Conduct reports this child's parents have not acknowledged yet. */
  toAcknowledge?: number;
};

export type ChildAttendance = {
  month: string;
  days: { date: string; status: AttendanceStatus }[];
  monthSummary: { counts: Counts; daysCounted: number; percent: number | null };
  overall: { percent: number | null; daysCounted: number };
};

export type ChildTimetable = { schedule: BellSchedule | null; slots: { day: number; periodIndex: number; subject: string; teacherName: string }[] };
export type Homework = { _id: string; title: string; dueDate: string; subject: string };
export type Consent = { purpose: string; decision: 'granted' | 'refused' | 'withdrawn' | null; decidedAt: string | null; method: string | null };
export type Message = { _id: string; from: 'parent' | 'staff'; body: string; at: string; authorName?: string };
export type Thread = { _id: string; studentId: string; subject: string; lastMessageAt: string; unread: boolean; closed: boolean; messages: Message[] };
export type ParentCourse = { courseId: string; title: string; code: string; teacherName: string; teacherEmail: string };
export type LiveMark = { _id: string; title: string; score: number | null; total: number | null };
export type LiveCourseMarks = ParentCourse & { items: LiveMark[] };
export type SentThread = Thread & { emailed?: boolean; teacherEmail?: string; teacherName?: string };
export type ParentCourseGradebook = {
  student: { _id: string; firstName: string; lastName?: string };
  course: { _id: string; title: string; groups?: unknown[]; gradeScale?: unknown; gradingPeriodSettings?: { allowStudentAllPeriods?: boolean; displayTotalsForAllPeriods?: boolean }; teacherName?: string };
  modules: { _id: string; title: string; assignments: unknown[] }[];
  groupAssignments: unknown[];
  submissions: { _id: string; assignment?: { _id: string } | string; grade?: number; feedback?: string }[];
  summary: {
    currentPercent: number | null;
    letterGrade: string | null;
    finalPercent: number | null;
    finalLetterGrade: string | null;
    gradingPeriodBreakdown?: import('../../services/gradingApi').GradingPeriodBreakdownRow[] | null;
  };
  policy: import('../../utils/gradeUtils').ResolvedGradingPolicy | null;
  gradingPeriods: import('../../services/gradingApi').GradingPeriod[];
};

import type { DateSheet, ReportCard } from '../registrar/examsApi';

export type ParentNotice = { _id: string; title: string; body: string; category: string; sentAt: string; readAt: string | null; studentIds?: string[] };

const c = (id: string) => `/api/parent/children/${id}`;

export const parentApi = {
  notices: () => registrarGet<{ data: ParentNotice[] }>('/api/parent/notices'),
  readNotice: (id: string) => registrarPost(`/api/parent/notices/${id}/read`),
  children: () => registrarGet<{ data: { guardian: { firstName: string; lastName?: string }; children: Child[] } }>('/api/parent/children'),
  attendance: (id: string, month?: string) => registrarGet<{ data: ChildAttendance }>(`${c(id)}/attendance`, { month }),
  timetable: (id: string) => registrarGet<{ data: ChildTimetable }>(`${c(id)}/timetable`),
  homework: (id: string) => registrarGet<{ data: Homework[] }>(`${c(id)}/homework`),
  leave: (id: string) => registrarGet<{ data: LeaveRequest[] }>(`${c(id)}/leave`),
  requestLeave: (id: string, body: { fromDate: string; toDate: string; reason: string; type: string }) => registrarPost<{ data: LeaveRequest }>(`${c(id)}/leave`, body),
  cancelLeave: (id: string, leaveId: string) => registrarPost(`${c(id)}/leave/${leaveId}/cancel`),
  consents: (id: string) => registrarGet<{ data: Consent[] }>(`${c(id)}/consents`),
  decideConsent: (id: string, purpose: string, decision: string) => registrarPost(`${c(id)}/consents`, { purpose, decision }),
  grades: (id: string) => registrarGet<{ data: LiveCourseMarks[] }>(`${c(id)}/grades`),
  courses: (id: string) => registrarGet<{ data: ParentCourse[] }>(`${c(id)}/courses`),
  courseGrades: (id: string, courseId: string) => registrarGet<{ data: ParentCourseGradebook }>(`${c(id)}/courses/${courseId}/grades`),
  threads: (id: string) => registrarGet<{ data: Thread[] }>(`${c(id)}/messages`),
  startThread: (id: string, subject: string, body: string, courseId: string) =>
    registrarPost<{ data: SentThread }>(`${c(id)}/messages`, { subject, body, courseId }),
  reply: (id: string, threadId: string, body: string) => registrarPost<{ data: Thread }>(`${c(id)}/messages/${threadId}`, { body }),
  markRead: (id: string, threadId: string) => registrarPost(`${c(id)}/messages/${threadId}/read`),
  reportCard: (id: string) => registrarGet<{ data: ReportCard }>(`${c(id)}/report-card`),
  dateSheet: (id: string) => registrarGet<{ data: DateSheet }>(`${c(id)}/date-sheet`),
  conduct: (id: string) => registrarGet<{ data: ChildConduct }>(`${c(id)}/conduct`),
  acknowledge: (id: string, incidentId: string) =>
    registrarPost<{ data: { _id: string; status: string; acknowledgedAt: string } }>(`${c(id)}/conduct/${incidentId}/acknowledge`),
  conductFilePath: (id: string, incidentId: string, fileId: string) => `${c(id)}/conduct/${incidentId}/files/${fileId}`,
  transport: (id: string) => registrarGet<{ data: ChildTransport }>(`${c(id)}/transport`),
  campus: (id: string) => registrarGet<{ data: ChildCampus }>(`${c(id)}/campus`),
  outPass: (id: string, body: { from: string; to: string; reason: string; goingWith?: string }) => registrarPost(`${c(id)}/out-pass`, body),
};

export type ConductReport = {
  _id: string;
  kind: 'concern' | 'merit';
  date: string;
  category: string;
  severity: string;
  description: string;
  attachments?: Attachment[];
  action: string;
  actionNote?: string;
  suspensionDays: number;
  status: string;
  acknowledgedAt?: string | null;
};
export type ChildConduct = {
  incidents: ConductReport[];
  visits: { _id: string; at: string; complaint: string; treatment?: string; medicineGiven?: string; outcome: string; temperatureC: number | null }[];
};

export const CONSENT_TEXT: Record<string, { title: string; text: string }> = {
  data_processing: { title: 'Keeping school records', text: 'The school keeps my child’s personal details to run admissions, attendance, exams and fees.' },
  apaar_id: { title: 'APAAR ID', text: 'The school may create my child’s APAAR (One Nation One Student) ID with the government.' },
  photo_publication: { title: 'Photos', text: 'The school may use photos of my child in its newsletter, website and social media.' },
  communication_sms: { title: 'SMS', text: 'The school may send me SMS messages about my child.' },
  communication_whatsapp: { title: 'WhatsApp', text: 'The school may send me WhatsApp messages about my child.' },
  trips_and_events: { title: 'Trips and events', text: 'My child may go on school trips and events. The school will still tell me about each one.' },
};
