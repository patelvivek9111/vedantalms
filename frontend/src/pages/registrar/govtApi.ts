import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPost, registrarUrl } from './registrarApi';

export type SchoolProfile = {
  name: string;
  nameRegional: string;
  address: string;
  district: string;
  block: string;
  state: string;
  pincode: string;
  phone: string;
  email: string;
  website: string;
  udiseCode: string;
  board: 'cbse' | 'icse' | 'state' | 'other';
  affiliationNumber: string;
  schoolCode: string;
  management: string;
  recognitionNumber: string;
  principalName: string;
  logo: string;
};

export type ExportRow = { studentId: string; name: string; classLevel: string; section: string; missing: string[]; warnings?: string[]; values: (string | number)[] };
export type Enrolment = { classLevel: string; total: number; gender: Record<string, number>; category: Record<string, number>; cwsn: number; minority: number };
export type Udise = { school: { name: string; udiseCode: string }; columns: string[]; rows: ExportRow[]; complete: number; enrolment: Enrolment[]; profileMissing: string[] };
export type Cbse = { type: 'registration' | 'loc'; classes: string[]; school: { name: string; affiliationNumber: string; schoolCode: string }; columns: string[]; rows: ExportRow[]; complete: number; profileMissing: string[] };

export const APAAR_STATUSES = ['not_started', 'pending', 'linked', 'refused', 'nogen'] as const;
export type ApaarStatus = (typeof APAAR_STATUSES)[number];
export const APAAR_LABEL: Record<ApaarStatus, string> = {
  not_started: 'Not started',
  pending: 'Requested',
  linked: 'Linked',
  refused: 'Family refused',
  nogen: 'Could not generate',
};
export type ApaarRow = {
  studentId: string;
  name: string;
  admissionNumber: string;
  classLevel: string;
  section: string;
  pen: string;
  apaarId: string;
  status: ApaarStatus;
  note: string;
  updatedAt: string | null;
  consent: 'granted' | 'refused' | 'withdrawn' | null;
};
export type Apaar = { counts: Record<ApaarStatus, number>; total: number; rows: ApaarRow[] };

async function put<T>(path: string, body: unknown) {
  const res = await axios.put(registrarUrl(path), body, { headers: registrarAuthHeaders() });
  return res.data as T;
}

export const govtApi = {
  profile: () => registrarGet<{ data: SchoolProfile }>('/api/sis/school-profile'),
  saveProfile: (body: Partial<SchoolProfile>) => put<{ data: SchoolProfile }>('/api/sis/school-profile', body),
  udise: (params: { classLevel?: string } = {}) => registrarGet<{ data: Udise }>('/api/sis/govt/udise', params),
  cbse: (type: 'registration' | 'loc', classLevel?: string) => registrarGet<{ data: Cbse }>('/api/sis/govt/cbse', { type, classLevel }),
  apaar: (params: { status?: string; classLevel?: string } = {}) => registrarGet<{ data: Apaar }>('/api/sis/govt/apaar', params),
  setApaar: (studentId: string, body: { status: ApaarStatus; apaarId?: string; note?: string }) => put<{ data: ApaarRow }>(`/api/sis/govt/apaar/${studentId}`, body),
  importApaar: (rows: Record<string, string>[]) => registrarPost<{ data: { updated: number; errors: { row: number; message: string }[] } }>('/api/sis/govt/apaar/import', { rows }),
};

const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
export const toCsv = (columns: string[], rows: (string | number)[][]) => [columns.map(q).join(','), ...rows.map((r) => r.map(q).join(','))].join('\r\n');

/** Parse a simple CSV (quoted fields allowed) into rows of cells. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQ = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') inQ = false;
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.trim())) out.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) out.push(row);
  return out;
}

/** Map an APAAR status sheet (any column order) to import rows. */
export function apaarRowsFromCsv(text: string) {
  const [head, ...body] = parseCsv(text);
  if (!head) return [];
  const norm = head.map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
  const find = (...names: string[]) => norm.findIndex((h) => names.includes(h));
  const idx = {
    admissionNumber: find('admissionnumber', 'admissionno', 'admno'),
    pen: find('pen', 'studentpen'),
    apaarId: find('apaarid', 'apaar'),
    status: find('status', 'apaarstatus'),
    note: find('note', 'reason', 'remarks'),
  };
  return body.map((r) => Object.fromEntries(Object.entries(idx).filter(([, i]) => i >= 0 && r[i]?.trim()).map(([k, i]) => [k, r[i].trim()])));
}
