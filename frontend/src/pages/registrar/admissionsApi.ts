import { registrarGet, registrarPatch, registrarPost } from './registrarApi';

export type Stage =
  | 'enquiry'
  | 'applied'
  | 'test_scheduled'
  | 'under_review'
  | 'offered'
  | 'accepted'
  | 'enrolled'
  | 'waitlisted'
  | 'rejected'
  | 'withdrawn';

export const STAGE_LABELS: Record<Stage, string> = {
  enquiry: 'Enquiry',
  applied: 'Applied',
  test_scheduled: 'Test scheduled',
  under_review: 'Under review',
  offered: 'Offered',
  accepted: 'Accepted',
  enrolled: 'Enrolled',
  waitlisted: 'Waitlisted',
  rejected: 'Not admitted',
  withdrawn: 'Withdrawn',
};

export const PIPELINE: Stage[] = ['enquiry', 'applied', 'test_scheduled', 'under_review', 'offered', 'accepted', 'enrolled'];

export const QUOTA_LABELS: Record<string, string> = {
  general: 'General',
  rte: 'RTE 25%',
  management: 'Management',
  staff_ward: 'Staff ward',
  sibling: 'Sibling',
  other: 'Other',
};

export const SOURCE_LABELS: Record<string, string> = {
  walk_in: 'Walk-in',
  phone: 'Phone',
  website: 'Website',
  referral: 'Referral',
  campaign: 'Campaign',
  sibling: 'Sibling',
  other: 'Other',
};

export const DOCUMENT_LABELS: Record<string, string> = {
  birth_certificate: 'Birth certificate',
  photo: 'Photo',
  address_proof: 'Address proof',
  transfer_certificate: 'Transfer certificate',
  previous_report_card: 'Previous report card',
  aadhaar: 'Aadhaar',
  caste_certificate: 'Caste certificate',
  income_certificate: 'Income certificate',
  disability_certificate: 'Disability certificate',
  medical_certificate: 'Medical certificate',
  other: 'Other',
};

export type Seat = { classLevel: string; quota: string; capacity: number };

export type Cycle = {
  _id: string;
  name: string;
  academicYear?: string;
  isOpen: boolean;
  applicationPrefix?: string;
  admissionNumberPrefix?: string;
  seats: Seat[];
  requiredDocuments: string[];
  publicFormEnabled?: boolean;
  publicToken?: string | null;
  publicFormIntro?: string;
};

export type SeatRow = Seat & { taken: number; pipeline: number; available: number };

export type Application = {
  _id: string;
  cycleId: string;
  applicationNumber: string;
  stage: Stage;
  source: string;
  quota: string;
  classLevel: string;
  applicant: { firstName: string; middleName?: string; lastName?: string; dateOfBirth?: string | null; gender?: string; previousSchool?: string };
  guardian: { name?: string; relationship?: string; phone?: string; email?: string };
  documents: { _id: string; type: string; status: 'pending' | 'received' | 'verified' | 'rejected'; note?: string }[];
  test?: { scheduledAt?: string | null; score?: number | null; maxScore?: number | null; remarks?: string };
  offer?: { offeredAt?: string | null; expiresAt?: string | null; section?: string };
  followUpAt?: string | null;
  notes?: { _id: string; text: string; at: string }[];
  stageHistory?: { from?: string | null; to: string; note?: string; at: string }[];
  studentRecordId?: string | null;
  updatedAt?: string;
};

export const admissionsApi = {
  cycles: () => registrarGet<{ data: Cycle[] }>('/api/sis/admissions/cycles'),
  createCycle: (body: Partial<Cycle>) => registrarPost<{ data: Cycle }>('/api/sis/admissions/cycles', body),
  updateCycle: (id: string, body: Partial<Cycle> & { regeneratePublicLink?: boolean }) => registrarPatch<{ data: Cycle }>(`/api/sis/admissions/cycles/${id}`, body),
  seats: (id: string) => registrarGet<{ data: { cycle: Cycle; seats: SeatRow[] } }>(`/api/sis/admissions/cycles/${id}/seats`),
  list: (params: Record<string, string | number | undefined>) =>
    registrarGet<{ data: Application[]; stageCounts: Record<string, number>; pagination: { total: number; totalPages: number } }>(
      '/api/sis/admissions/applications',
      params
    ),
  create: (body: Record<string, unknown>) => registrarPost<{ data: Application }>('/api/sis/admissions/applications', body),
  get: (id: string) =>
    registrarGet<{ data: { application: Application; cycle: Cycle; allowedStages: Stage[] } }>(`/api/sis/admissions/applications/${id}`),
  update: (id: string, body: Record<string, unknown>) => registrarPatch<{ data: Application }>(`/api/sis/admissions/applications/${id}`, body),
  setDocument: (id: string, body: Record<string, unknown>) =>
    registrarPost<{ data: Application }>(`/api/sis/admissions/applications/${id}/documents`, body),
  addNote: (id: string, text: string) => registrarPost<{ data: Application }>(`/api/sis/admissions/applications/${id}/notes`, { text }),
  move: (id: string, body: Record<string, unknown>) => registrarPost<{ data: Application }>(`/api/sis/admissions/applications/${id}/stage`, body),
  enroll: (id: string, body: Record<string, unknown>) =>
    registrarPost<{ data: { student: { _id: string; admissionNumber: string } } }>(`/api/sis/admissions/applications/${id}/enroll`, body),
};

export const applicantName = (a: Application) => [a.applicant.firstName, a.applicant.lastName].filter(Boolean).join(' ');
