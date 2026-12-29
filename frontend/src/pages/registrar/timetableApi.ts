import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';

export type ClassGroup = {
  _id: string;
  academicYear: string;
  classLevel: string;
  section: string;
  label: string;
  room?: string;
  classTeacherId?: string | null;
  classTeacherName?: string;
  studentCount?: number;
};

export type ClassSubject = {
  _id: string;
  subject: string;
  code?: string;
  teacherId?: string | null;
  teacherName?: string;
  periodsPerWeek: number;
  maxPerDay: number;
  placed: number;
  lmsCourseId?: string | null;
  lmsCourseTitle?: string;
  lmsCourseCode?: string;
  meetings?: { day: number; periodIndex: number; start: string; end: string }[];
};

/** How many of a class are in the courses linked to its subjects. */
export type ClassCourseStatus = { courses: number; students: number; noLogin: number; missing: number };

export type Period = { index: number; label?: string; start: string; end: string; isBreak?: boolean; days?: number[] };

/** Empty period.days means the period runs on every school day. */
export function periodRunsOnDay(period: Period | undefined, day: number, schoolDays: number[]) {
  if (!period) return false;
  if (!schoolDays.includes(day)) return false;
  if (!period.days?.length) return true;
  return period.days.includes(day);
}
export type BellSchedule = { _id: string; name: string; isDefault: boolean; days: number[]; periods: Period[] };

export type Slot = {
  _id: string;
  classGroupId: string;
  day: number;
  periodIndex: number;
  classSubjectId: string;
  subject: string;
  classLabel: string;
  teacherId?: string | null;
  teacherName: string;
  room?: string;
  locked?: boolean;
};

export const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

async function del<T>(path: string, data?: unknown) {
  const res = await axios.delete(registrarUrl(path), { headers: registrarAuthHeaders(), data });
  return res.data as T;
}

async function put<T>(path: string, body: unknown) {
  const res = await axios.put(registrarUrl(path), body, { headers: registrarAuthHeaders() });
  return res.data as T;
}

export const timetableApi = {
  classes: (academicYear?: string) => registrarGet<{ data: ClassGroup[] }>('/api/sis/classes', { academicYear }),
  classLevels: (academicYear?: string) => registrarGet<{ data: string[] }>('/api/sis/class-levels', { academicYear }),
  unplacedClasses: (academicYear?: string) =>
    registrarGet<{ data: { classLevel: string; section: string; label: string; studentCount: number }[] }>(
      '/api/sis/unplaced-classes',
      { academicYear }
    ),
  bulkClasses: (body: { academicYear: string; classLevels: string[]; sections: string[] }) =>
    registrarPost<{ data: { created: number } }>('/api/sis/classes/bulk', body),
  updateClass: (id: string, body: Record<string, unknown>) => registrarPatch(`/api/sis/classes/${id}`, body),
  deleteClass: (id: string) => del<{ data: { removed: boolean; archived?: boolean; message?: string } }>(`/api/sis/classes/${id}`),
  subjects: (classId: string) => registrarGet<{ data: ClassSubject[] }>(`/api/sis/classes/${classId}/subjects`),
  courseStatus: (classId: string) => registrarGet<{ data: ClassCourseStatus }>(`/api/sis/classes/${classId}/course-enrollment`),
  enrollClass: (classId: string) => registrarPost<{ data: ClassCourseStatus }>(`/api/sis/classes/${classId}/course-enrollment`, {}),
  addSubject: (classId: string, body: Record<string, unknown>) => registrarPost(`/api/sis/classes/${classId}/subjects`, body),
  updateSubject: (id: string, body: Record<string, unknown>) => registrarPatch(`/api/sis/subjects/${id}`, body),
  deleteSubject: (id: string) => del(`/api/sis/subjects/${id}`),
  bellSchedules: () => registrarGet<{ data: BellSchedule[] }>('/api/sis/bell-schedules'),
  saveBellSchedule: (id: string | null, body: Partial<BellSchedule>) =>
    id ? registrarPatch<{ data: BellSchedule }>(`/api/sis/bell-schedules/${id}`, body) : registrarPost<{ data: BellSchedule }>('/api/sis/bell-schedules', body),
  timetable: (classId: string) =>
    registrarGet<{ data: { class: ClassGroup; schedule: BellSchedule | null; slots: Slot[] } }>(`/api/sis/classes/${classId}/timetable`),
  setSlot: (classId: string, body: Record<string, unknown>) => put(`/api/sis/classes/${classId}/timetable`, body),
  clearSlot: (classId: string, body: { day: number; periodIndex: number }) => del(`/api/sis/classes/${classId}/timetable`, body),
  generate: (body: { academicYear: string; classGroupIds?: string[] }) =>
    registrarPost<{ data: { classes: number; placed: number; unplaced: { classLabel: string; subject: string; periodsNotPlaced: number }[] } }>(
      '/api/sis/timetable/generate',
      body
    ),
  coverNeeded: (date: string, absentTeacherIds: string[]) =>
    registrarGet<{ data: { slots: (Slot & { substitution: null | { _id: string; substituteName: string; reason?: string } })[] } }>(
      '/api/sis/substitutions',
      { date, absentTeacherIds: absentTeacherIds.join(',') }
    ),
  freeTeachers: (date: string, periodIndex: number) =>
    registrarGet<{ data: { _id: string; name: string; periodsThatDay: number }[] }>('/api/sis/substitutions/free-teachers', { date, periodIndex }),
  assignSubstitute: (body: Record<string, unknown>) => registrarPost('/api/sis/substitutions', body),
  removeSubstitute: (id: string) => del(`/api/sis/substitutions/${id}`),
  teachers: () => registrarGet<{ data: { _id: string; name: string }[] }>('/api/sis/teachers'),
  mine: (date?: string) =>
    registrarGet<{ data: { schedule: BellSchedule | null; slots: Slot[]; cover: (Slot & { reason?: string })[] } }>('/api/sis/timetable/me', { date }),
};

export function currentAcademicYear(now = new Date()) {
  // Indian school years start in April.
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
