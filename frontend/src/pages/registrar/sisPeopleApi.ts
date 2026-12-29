import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';

export type StudentStatus = 'applicant' | 'enrolled' | 'alumni' | 'withdrawn' | 'transferred';

export type StudentRecord = {
  photoFileId?: string | null;
  _id: string;
  admissionNumber: string;
  /** The student's own login, when linked. */
  userId?: string | null;
  firstName: string;
  middleName?: string;
  lastName?: string;
  nameRegional?: string;
  dateOfBirth?: string | null;
  gender?: string;
  socialCategory?: string;
  bloodGroup?: string;
  status: StudentStatus;
  admissionDate?: string | null;
  leftDate?: string | null;
  classLevel?: string;
  section?: string;
  rollNumber?: string;
  house?: string;
  /** The school year of the class above. Set to next year once year end moves the student up. */
  classYear?: string;
  programId?: string | null;
  college?: { semester?: number; batch?: string; universityEnrollmentNumber?: string };
  ids?: { apaarId?: string; apaarStatus?: string; pen?: string; aadhaarLast4?: string; boardRegistrationNumber?: string };
  contact?: { phone?: string; email?: string };
  address?: { line1?: string; line2?: string; city?: string; district?: string; state?: string; pincode?: string };
  medical?: { allergies?: string; conditions?: string; emergencyNotes?: string };
  govt?: {
    motherTongue?: string;
    religion?: string;
    minority?: boolean;
    bpl?: boolean;
    aay?: boolean;
    cwsn?: boolean;
    disabilityType?: string;
    nationality?: string;
    medium?: string;
    boardSubjects?: { code: string; name: string }[];
  };
  previousSchool?: string;
};

export type Guardian = {
  _id: string;
  firstName: string;
  lastName?: string;
  phone?: string;
  alternatePhone?: string;
  email?: string;
  occupation?: string;
  preferredLanguage?: string;
  userId?: string | null;
};

export type GuardianLink = {
  _id: string;
  guardianId: string;
  relationship: string;
  isPrimary: boolean;
  livesWithStudent: boolean;
  canPickUp: boolean;
  receivesCommunication: boolean;
  canViewRecords: boolean;
  isFeePayer: boolean;
  custodyNote?: string;
};

export type ConsentRecord = {
  _id: string;
  guardianId?: string | null;
  purpose: string;
  decision: 'granted' | 'refused' | 'withdrawn';
  method: string;
  note?: string;
  decidedAt: string;
};

export type StudentLogin = {
  _id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  personalEmail?: string;
  pendingPasswordSetup?: boolean;
  accountStatus?: string;
};

export type StudentDetail = {
  student: StudentRecord;
  /** The student's own sign-in, when the record is linked to one. */
  login?: StudentLogin | null;
  guardians: { link: GuardianLink; guardian: Guardian }[];
  consents: ConsentRecord[];
  currentConsent: Record<string, string>;
};

export const STATUS_LABELS: Record<StudentStatus, string> = {
  applicant: 'Applicant',
  enrolled: 'Enrolled',
  alumni: 'Alumni',
  withdrawn: 'Withdrawn',
  transferred: 'Transferred out',
};

export const RELATIONSHIPS = ['mother', 'father', 'guardian', 'grandparent', 'sibling', 'relative', 'other'];

export const CONSENT_PURPOSES: Record<string, string> = {
  data_processing: 'Keeping student data',
  apaar_id: 'APAAR ID',
  photo_publication: 'Photos in publications',
  communication_sms: 'SMS messages',
  communication_whatsapp: 'WhatsApp messages',
  health_information: 'Health information',
  trips_and_events: 'Trips and events',
  other: 'Other',
};

export const CONSENT_METHODS: Record<string, string> = {
  paper_form: 'Paper form',
  digital: 'Digital',
  verbal_recorded: 'Verbal (noted)',
  other: 'Other',
};

export function errorMessage(err: unknown, fallback: string) {
  const data = (err as { response?: { data?: { message?: unknown; error?: unknown } } } | null)?.response?.data;
  const message = data?.message ?? data?.error;
  return message ? String(message) : fallback;
}

export type AppAccessResult = {
  userId: string;
  email: string;
  notifyEmail?: string;
  created: boolean;
  inviteUrl: string | null;
  pendingSetup: boolean;
  emailed?: boolean;
};

/** A student who can sign in but has no student record. */
export type SignInAccount = {
  _id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  admissionNumber?: string;
  suspended?: boolean;
  /** A record with no login that is this student (`sure`), or has the same name. */
  match?: { recordId: string; admissionNumber: string; sure: boolean } | null;
};

export type RecordsFromLogins = {
  created: { userId: string; recordId: string; name: string; admissionNumber: string }[];
  skipped: { userId: string; name: string; reason: string }[];
};

export const sisPeople = {
  withoutRecord: (params: Record<string, string | number | undefined>) =>
    registrarGet<{ data: SignInAccount[]; pagination: { page: number; total: number; totalPages: number } }>('/api/sis/students/without-record', params),
  createFromLogins: (body: { userIds: string[]; classLevel?: string; section?: string; programId?: string; semester?: number }) =>
    registrarPost<{ data: RecordsFromLogins }>('/api/sis/students/from-logins', body),
  grantAppAccess: (guardianId: string) => registrarPost<{ data: AppAccessResult }>(`/api/sis/guardians/${guardianId}/app-access`),
  revokeAppAccess: async (guardianId: string) =>
    (await axios.delete(registrarUrl(`/api/sis/guardians/${guardianId}/app-access`), { headers: registrarAuthHeaders() })).data,
  list: (params: Record<string, string | number | undefined>) =>
    registrarGet<{ data: StudentRecord[]; pagination: { page: number; total: number; totalPages: number } }>(
      '/api/sis/students',
      params
    ),
  endLeftAccess: (studentIds: string[]) => registrarPost<{ data: { ended: number } }>('/api/sis/students/end-left-access', { studentIds }),
  create: (body: Partial<StudentRecord> & { ids?: Record<string, string> }) =>
    registrarPost<{ data: StudentRecord }>('/api/sis/students', body),
  get: (id: string) => registrarGet<{ data: StudentDetail }>(`/api/sis/students/${id}`),
  update: (id: string, body: Record<string, unknown>) =>
    registrarPatch<{ data: StudentRecord }>(`/api/sis/students/${id}`, body),
  addGuardian: (id: string, body: Record<string, unknown>) =>
    registrarPost<{ data: { guardian: Guardian; link: GuardianLink } }>(`/api/sis/students/${id}/guardians`, body),
  updateGuardian: (id: string, body: Record<string, unknown>) =>
    registrarPatch<{ data: Guardian }>(`/api/sis/guardians/${id}`, body),
  updateLink: (linkId: string, body: Record<string, unknown>) =>
    registrarPatch<{ data: GuardianLink }>(`/api/sis/guardian-links/${linkId}`, body),
  removeLink: async (linkId: string) => {
    const res = await axios.delete(registrarUrl(`/api/sis/guardian-links/${linkId}`), {
      headers: registrarAuthHeaders(),
    });
    return res.data;
  },
  grantLogin: (id: string, email: string, notifyEmail: string) =>
    registrarPost<{ data: AppAccessResult }>(`/api/sis/students/${id}/login`, { email, notifyEmail }),
  resendPasswordLink: (id: string, notifyEmail: string) =>
    registrarPost<{ data: AppAccessResult }>(`/api/sis/students/${id}/login/resend`, { notifyEmail }),
  recordConsent: (id: string, body: Record<string, unknown>) =>
    registrarPost<{ data: ConsentRecord }>(`/api/sis/students/${id}/consents`, body),
};

export function fullName(p: { firstName?: string; middleName?: string; lastName?: string }) {
  return [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ');
}
