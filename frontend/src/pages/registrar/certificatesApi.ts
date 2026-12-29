import { registrarGet, registrarPost } from './registrarApi';
import type { SchoolProfile } from './govtApi';

export const CERT_TYPES = ['bonafide', 'tc', 'character', 'migration'] as const;
export type CertType = (typeof CERT_TYPES)[number];
export const CERT_LABEL: Record<CertType, string> = {
  bonafide: 'Bonafide certificate',
  tc: 'Transfer certificate',
  character: 'Character certificate',
  migration: 'Migration certificate',
};

export type CertData = Record<string, string | number | boolean | string[] | null | undefined> & {
  name: string;
  admissionNumber: string;
  gender?: string;
  dateOfBirth: string;
  dateOfBirthWords: string;
  mother: string;
  father: string;
  classLevel: string;
  classWords: string;
  section: string;
  academicYear: string;
};

export type Certificate = {
  _id: string;
  type: CertType;
  number: string;
  studentId: string;
  data: CertData;
  verifyCode: string;
  duplicateOf: string | null;
  status: 'issued' | 'cancelled';
  cancelReason?: string;
  issuedAt: string;
  verifyUrl?: string;
  /** Set when a transfer certificate was issued but the student's login could not be turned off. */
  accessError?: boolean;
  school?: SchoolProfile;
};

export type Verification = {
  valid: boolean;
  status: 'issued' | 'cancelled';
  type: CertType;
  number: string;
  duplicate: boolean;
  issuedAt: string;
  cancelledAt: string | null;
  student: { name: string; admissionNumber: string; classLevel: string; dateOfBirth: string };
  school: { name: string; address: string; udiseCode: string; affiliationNumber: string };
};

export const certificatesApi = {
  list: (params: { studentId?: string; type?: string } = {}) => registrarGet<{ data: Certificate[] }>('/api/sis/certificates', params),
  get: (id: string) => registrarGet<{ data: Certificate }>(`/api/sis/certificates/${id}`),
  issue: (studentId: string, body: Record<string, unknown>) => registrarPost<{ data: Certificate }>(`/api/sis/students/${studentId}/certificates`, body),
  cancel: (id: string, reason: string) => registrarPost<{ data: Certificate }>(`/api/sis/certificates/${id}/cancel`, { reason }),
};
