import api from '../../services/api';
import type { DeskRow } from '../help/helpApi';

export type SchoolStats = {
  people: number;
  students: number;
  teachers: number;
  admins: number;
  adminInvited: boolean;
  lastSignIn: string | null;
  maxPeople: number | null;
  ticketsWithSchool: number;
  ticketsWithUs: number;
};

export type StudentEmailMode = 'auto-generate' | 'already-provided';

export type School = {
  _id: string;
  name: string;
  code: string;
  institutionMode: 'school' | 'college' | 'mixed';
  timezone: string;
  planCode: string;
  workflowState: 'active' | 'suspended';
  /** Made-up people for showing the product. Set when it is created. */
  isDemo?: boolean;
  domain?: string;
  studentEmailMode?: StudentEmailMode;
  createdAt: string;
  stats: SchoolStats;
  /** MySl8te's own admins sign in through this one. */
  holdsPlatformAdmins: boolean;
};

export type SchoolChange = {
  id: string;
  action: 'created' | 'suspended' | 'restored' | 'admin_invited' | 'deleted' | 'demo_dates';
  at: string;
  by: string;
  detail: { email?: string };
};

export type SchoolDetail = School & {
  hosts: string[];
  /** How many people each plan allows. */
  planLimits: Record<string, number>;
  admins: { id: string; name: string; email: string; lastSignIn: string | null; suspended: boolean }[];
  invites: { id: string; email: string; expiresAt: string }[];
  changes: SchoolChange[];
};

export type Invite = { email: string; expiresAt: string; inviteUrl: string; emailed: boolean };

export type Enquiry = {
  id: string;
  name: string;
  email: string;
  organization: string;
  jobTitle: string;
  userCount: string;
  extra: string;
  status: 'new' | 'contacted' | 'rejected' | 'provisioned';
  createdAt: string;
};

type Rows<T> = { total: number; rows: T[] };
export type Overview = {
  tickets: { open: number; passedOn: Rows<DeskRow>; late: Rows<DeskRow> };
  enquiries: Rows<Enquiry>;
  schools: School[];
};

export type NewSchool = {
  name: string;
  code: string;
  institutionMode: string;
  timezone: string;
  planCode: string;
  host?: string;
  adminEmail?: string;
  adminPassword?: string;
  adminFirstName?: string;
  adminLastName?: string;
  leadId?: string;
};

export type SchoolEdit = Partial<Pick<School, 'name' | 'timezone' | 'workflowState' | 'domain' | 'studentEmailMode'> & { institutionMode: string }>;

const data = async <T>(call: Promise<{ data: { data: T } }>): Promise<T> => (await call).data.data;
const at = (id: string) => `/platform/accounts/${id}`;

export const platformApi = {
  overview: () => data<Overview>(api.get('/platform/overview')),
  schools: () => data<School[]>(api.get('/platform/accounts')),
  school: (id: string) => data<SchoolDetail>(api.get(at(id))),
  create: (body: NewSchool) => data<{ account: School; invite: Invite | null }>(api.post('/platform/accounts', body)),
  update: (id: string, body: SchoolEdit) => data<School>(api.patch(at(id), body)),
  setLimits: (id: string, body: { planCode?: string; maxSeats?: number }) => data(api.put(`${at(id)}/quota`, body)),
  inviteAdmin: (id: string, email: string) => data<Invite>(api.post(`${at(id)}/admin-invites`, { email })),
  removeInvite: (id: string, inviteId: string) => data(api.delete(`${at(id)}/admin-invites/${inviteId}`)),
  updateEnquiry: (id: string, status: Enquiry['status']) => data<Enquiry>(api.patch(`/platform/leads/${id}`, { status })),
};

/** Every platform page reads under this, so one refresh after a change updates them all. */
export const PLATFORM_KEY = ['platform'];

export const TYPES = [
  { id: 'school', label: 'School' },
  { id: 'college', label: 'College or university' },
  { id: 'mixed', label: 'School and college together' },
] as const;
export const typeLabel = (id: string) => TYPES.find((t) => t.id === id)?.label ?? 'School';

export const PLANS = [
  { id: 'free', label: 'Free' },
  { id: 'starter', label: 'Starter' },
  { id: 'standard', label: 'Standard' },
  { id: 'enterprise', label: 'Enterprise' },
] as const;

export function timezones(current?: string): string[] {
  // Older browsers cannot list them.
  const listed = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  return [...new Set(['Asia/Kolkata', 'UTC', ...(current ? [current] : []), ...listed])];
}

/** The page where this school's people sign in. */
export const signInLink = (code: string) => `${window.location.origin}/login?account=${encodeURIComponent(code)}`;

/** What someone should look at, most pressing first. Empty when the school is fine. */
export function attention({ workflowState, stats, holdsPlatformAdmins }: School): string {
  if (workflowState === 'suspended') return 'Suspended';
  if (stats.admins === 0 && !holdsPlatformAdmins) return stats.adminInvited ? 'Admin has not joined yet' : 'No admin yet';
  if (stats.maxPeople && stats.people >= stats.maxPeople) return 'Full';
  if (stats.maxPeople && stats.people >= stats.maxPeople * 0.9) return 'Almost full';
  return '';
}

/** "Green Valley School" gives "GVS", and a single word gives its start. */
export function suggestCode(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9\s]/g, '').split(/\s+/).filter(Boolean);
  const code = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '');
  return code.slice(0, 12);
}
