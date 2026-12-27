import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';

export const CONCERN_CATEGORIES: Record<string, string> = {
  late: 'Late',
  uniform: 'Uniform',
  homework: 'Homework not done',
  disruption: 'Disrupting class',
  misconduct: 'Misconduct',
  bullying: 'Bullying',
  fighting: 'Fighting',
  damage: 'Damage to property',
  cheating: 'Cheating',
  mobile_phone: 'Mobile phone',
  substance: 'Tobacco, alcohol or drugs',
  other: 'Other',
};
export const MERIT_CATEGORIES: Record<string, string> = {
  helping: 'Helping others',
  leadership: 'Leadership',
  achievement: 'Achievement',
  improvement: 'Big improvement',
  kindness: 'Kindness',
};
export const CATEGORY_TEXT: Record<string, string> = { ...CONCERN_CATEGORIES, ...MERIT_CATEGORIES };
export const SEVERITY_TEXT: Record<string, string> = { minor: 'Minor', major: 'Major', serious: 'Serious' };
export const ACTION_TEXT: Record<string, string> = {
  none: 'No action yet',
  warning: 'Warning',
  parent_called: 'Parent called',
  parent_meeting: 'Parent meeting',
  detention: 'Detention',
  suspension: 'Suspension',
  counselling: 'Sent to counsellor',
  apology: 'Apology',
  other: 'Other',
};
export const NOTE_KIND_TEXT: Record<string, string> = { session: 'Session', follow_up: 'Follow-up', parent_meeting: 'Parent meeting', referral: 'Referral', observation: 'Observation' };
export const CONCERN_AREA_TEXT: Record<string, string> = {
  academic: 'Studies',
  emotional: 'Feelings and mood',
  family: 'Family',
  peer: 'Friends and peers',
  behaviour: 'Behaviour',
  career: 'Career',
  health: 'Health',
  safety: 'Safety',
  other: 'Other',
};
export const OUTCOME_TEXT: Record<string, string> = { back_to_class: 'Back to class', rested: 'Rested in sick room', sent_home: 'Sent home', hospital: 'Taken to hospital' };

export type MiniStudent = { _id: string; firstName: string; lastName?: string; admissionNumber: string; classLevel?: string; section?: string; rollNumber?: string };
export type PickerClass = { _id: string; label: string; classLevel?: string; section?: string; academicYear?: string };
export type Attachment = { fileAssetId: string; name: string; size: number; mimeType: string };
export type Incident = {
  _id: string;
  kind: 'concern' | 'merit';
  studentIds: string[];
  students: MiniStudent[];
  date: string;
  category: string;
  severity: 'minor' | 'major' | 'serious';
  place?: string;
  description: string;
  attachments?: Attachment[];
  action: string;
  actionNote?: string;
  suspensionDays: number;
  status: 'open' | 'resolved';
  shareWithParent: boolean;
  parentNotifiedAt?: string | null;
  /** One per student, once the report is shared. */
  parents?: { studentId: string; state: 'acknowledged' | 'waiting' | 'no_account'; at: string | null }[];
  /** For whoever made the report: send an older one to the parents, or close one with no parent login to wait for. */
  canShare?: boolean;
  canClose?: boolean;
  reportedBy: string;
  reportedByName: string;
  resolvedByName?: string;
  /** Why the admin closed it before the parent acknowledged it. */
  closeReason?: string;
};
export type Access = { office: boolean; admin: boolean; counsellor: boolean; nurse: boolean; librarian?: boolean; warden?: boolean };
export type Note = {
  _id: string;
  studentId: string;
  counsellorId: string;
  counsellorName: string;
  date: string;
  kind: string;
  concern: string;
  safeguarding: boolean;
  shareWithAdmin: boolean;
  nextDate: string | null;
  readable: boolean;
  notes: string | null;
  plan: string | null;
  referredTo: string | null;
};
export type Caseload = { access: 'counsellor' | 'admin'; followUps: { student: MiniStudent; nextDate: string; concern: string }[]; students: { student: MiniStudent; lastSeen: string; sessions: number; safeguarding: boolean }[] };
export type HealthVisit = { _id: string; studentId: string; at: string; complaint: string; temperatureC: number | null; treatment?: string; medicineGiven?: string; outcome: string; parentNotifiedAt?: string | null; student?: MiniStudent | null };
export type HealthCard = {
  student: MiniStudent & { bloodGroup?: string; medical?: { allergies?: string; conditions?: string; emergencyNotes?: string } };
  guardians: { name: string; relationship: string; phone: string }[];
  recent: HealthVisit[];
};
export type WarningRow = {
  student: MiniStudent;
  classGroupId: string | null;
  attendancePercent: number | null;
  level: 'watch' | 'high';
  score: number;
  flags: { code: string; level: 'watch' | 'high'; text: string }[];
};
export type WelfareStaff = { counsellorIds: string[]; nurseIds: string[]; librarianIds?: string[]; wardenIds?: string[]; staff: { _id: string; name: string; email: string; role: string }[] };

const b = '/api/sis/welfare';
export const welfareApi = {
  me: () => registrarGet<{ data: Access }>(`${b}/me`),
  findStudents: (q: string) => registrarGet<{ data: MiniStudent[] }>(`${b}/students`, { q }),
  pickerClasses: () => registrarGet<{ data: PickerClass[] }>(`${b}/classes`),
  classStudents: (classGroupId: string) => registrarGet<{ data: MiniStudent[] }>(`${b}/classes/${classGroupId}/students`),
  staff: () => registrarGet<{ data: WelfareStaff }>(`${b}/staff`),
  saveStaff: async (body: { counsellorIds?: string[]; nurseIds?: string[]; librarianIds?: string[]; wardenIds?: string[] }) => (await axios.put(registrarUrl(`${b}/staff`), body, { headers: registrarAuthHeaders() })).data as { data: WelfareStaff },
  incidents: (params: { status?: string; kind?: string; studentId?: string; limit?: number } = {}) => registrarGet<{ data: Incident[] }>(`${b}/incidents`, params),
  report: (body: Record<string, unknown>, files: File[] = []) => {
    if (!files.length) return registrarPost<{ data: Incident }>(`${b}/incidents`, body);
    const form = new FormData();
    form.append('report', JSON.stringify(body));
    files.forEach((file) => form.append('files', file));
    return registrarPost<{ data: Incident }>(`${b}/incidents`, form);
  },
  filePath: (id: string, fileId: string) => `${b}/incidents/${id}/files/${fileId}`,
  updateIncident: (id: string, body: Record<string, unknown>) => registrarPatch<{ data: Incident }>(`${b}/incidents/${id}`, body),
  caseload: () => registrarGet<{ data: Caseload }>(`${b}/counselling`),
  notes: (studentId: string) => registrarGet<{ data: { student: MiniStudent; access: 'counsellor' | 'admin'; notes: Note[] } }>(`${b}/students/${studentId}/counselling`),
  addNote: (studentId: string, body: Record<string, unknown>) => registrarPost<{ data: Note }>(`${b}/students/${studentId}/counselling`, body),
  updateNote: (id: string, body: Record<string, unknown>) => registrarPatch<{ data: Note }>(`${b}/counselling/${id}`, body),
  visits: (params: { studentId?: string } = {}) => registrarGet<{ data: HealthVisit[] }>(`${b}/health`, params),
  healthCard: (studentId: string) => registrarGet<{ data: HealthCard }>(`${b}/students/${studentId}/health`),
  recordVisit: (body: Record<string, unknown>) => registrarPost<{ data: HealthVisit }>(`${b}/health`, body),
  earlyWarning: (params: { classGroupId?: string; days?: number } = {}) => registrarGet<{ data: { windowDays: number; rows: WarningRow[] } }>(`${b}/early-warning`, params),
};

export const studentName = (s?: { firstName?: string; lastName?: string } | null) => [s?.firstName, s?.lastName].filter(Boolean).join(' ');
export const classLabel = (s?: { classLevel?: string; section?: string } | null) => [s?.classLevel, s?.section].filter(Boolean).join('-');
/** A chosen date is stored as midnight UTC, so it is shown in UTC; otherwise it slips a day in the Americas. */
export const when = (d?: string | null) => {
  if (!d) return '';
  const date = new Date(d);
  const dateOnly = date.getTime() % 86400000 === 0;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(dateOnly ? { timeZone: 'UTC' } : {}) });
};
export const whenTime = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
