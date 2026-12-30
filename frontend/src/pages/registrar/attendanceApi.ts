import { localDay } from '../../utils/localDateTime';
import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';

export const STATUSES = ['present', 'absent', 'late', 'half_day', 'leave', 'excused'] as const;
export type AttendanceStatus = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: 'Present',
  absent: 'Absent',
  late: 'Late',
  half_day: 'Half day',
  leave: 'Leave',
  excused: 'Excused',
};

export const STATUS_SHORT: Record<AttendanceStatus, string> = {
  present: 'P',
  absent: 'A',
  late: 'L',
  half_day: 'H',
  leave: 'LV',
  excused: 'E',
};

export type StudentLite = {
  _id: string;
  firstName: string;
  middleName?: string;
  lastName?: string;
  admissionNumber?: string;
  rollNumber?: string;
  classLevel?: string;
  section?: string;
};

export type MyClass = { _id: string; academicYear: string; label: string; isClassTeacher: boolean; markedToday: boolean; wholeDay?: boolean; periods?: { index: number; label: string; days: number[] | null }[] };

export type Register = {
  class: { _id: string; label: string; academicYear: string };
  date: string;
  period: number;
  marked: boolean;
  markedAt: string | null;
  students: (StudentLite & { status: AttendanceStatus | null; note: string; onLeave: boolean })[];
};

export type Counts = Record<AttendanceStatus, number>;
export type SaveResult = { saved: number; notMarked: number; counts: Counts; parentsAlerted: number };

export type SchoolDay = {
  date: string;
  classes: { classGroupId: string; label: string; marked: boolean; counts: Counts | null; percent: number | null }[];
  notMarked: string[];
  absentees: StudentLite[];
};

export type StudentAttendance = {
  counts: Counts;
  daysCounted: number;
  percent: number | null;
  months: { month: string; counts: Counts; daysCounted: number; percent: number | null }[];
  recentAbsences: { date: string; status: AttendanceStatus }[];
};

export type LowRow = { studentId: string; daysCounted: number; percent: number; student: StudentLite };

export type MonthRegister = {
  class: { _id: string; label: string };
  month: string;
  days: string[];
  rows: { student: StudentLite; marks: (AttendanceStatus | null)[]; counts: Counts; daysCounted: number; percent: number | null }[];
};

export type LeaveRequest = {
  _id: string;
  studentId: string;
  fromDate: string;
  toDate: string;
  reason: string;
  type: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  decisionNote?: string;
  student: StudentLite | null;
};

export const studentName = (s?: StudentLite | null) => (s ? [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ') : 'Unknown');
export const todayIso = () => localDay();

const base = '/api/sis/attendance';

export const attendanceApi = {
  myClasses: () => registrarGet<{ data: MyClass[] }>(`${base}/my-classes`),
  register: (classId: string, date: string, period = -1) => registrarGet<{ data: Register }>(`${base}/classes/${classId}`, { date, period }),
  save: async (classId: string, body: { date: string; period?: number; entries: { studentId: string; status: AttendanceStatus; note?: string }[] }) => {
    const res = await axios.put(registrarUrl(`${base}/classes/${classId}`), body, { headers: registrarAuthHeaders() });
    return res.data as { data: SaveResult };
  },
  month: (classId: string, month: string) => registrarGet<{ data: MonthRegister }>(`${base}/classes/${classId}/month`, { month }),
  today: (date?: string) => registrarGet<{ data: SchoolDay }>(`${base}/today`, { date }),
  low: (params: { from?: string; to?: string; threshold?: number }) => registrarGet<{ data: LowRow[] }>(`${base}/low`, params),
  student: (studentId: string, params: { from?: string; to?: string } = {}) => registrarGet<{ data: StudentAttendance }>(`${base}/students/${studentId}`, params),
  leave: (params: { status?: string; classId?: string } = {}) => registrarGet<{ data: LeaveRequest[] }>(`${base}/leave`, params),
  requestLeave: (body: { studentId: string; fromDate: string; toDate?: string; reason: string; type?: string }) =>
    registrarPost<{ data: LeaveRequest }>(`${base}/leave`, body),
  decideLeave: (id: string, status: 'approved' | 'rejected', note?: string) => registrarPatch<{ data: LeaveRequest }>(`${base}/leave/${id}`, { status, note }),
};

/** CSV for a month register: one row per student, a column per marked day, then the %. */
export function monthCsv(m: MonthRegister) {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Roll', 'Admission no.', 'Name', ...m.days.map((d) => d.slice(8)), 'Days counted', 'Attendance %'];
  const lines = m.rows.map((r) =>
    [r.student.rollNumber, r.student.admissionNumber, studentName(r.student), ...r.marks.map((x) => (x ? STATUS_SHORT[x] : '')), r.daysCounted, r.percent ?? '']
      .map(q)
      .join(',')
  );
  return [head.map(q).join(','), ...lines].join('\r\n');
}
