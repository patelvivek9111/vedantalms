import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from '../registrar/registrarApi';

/** All amounts from the server are paise. */
export const inr = (paise: number | null | undefined) =>
  `₹${((paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const toPaise = (rupees: string | number) => Math.round(Number(String(rupees).replace(/,/g, '')) * 100);
export const toRupees = (paise: number) => (paise / 100).toFixed(2).replace(/\.00$/, '');
export const dateIn = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

export type StudentLite = { _id: string; firstName: string; middleName?: string; lastName?: string; admissionNumber?: string; classLevel?: string; section?: string; rollNumber?: string };
export const nameOf = (s?: StudentLite | null) => (s ? [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ') : '');
export const classOf = (s?: StudentLite | null) => (s?.classLevel ? `${s.classLevel}${s.section ? `-${s.section}` : ''}` : '');

export type FeeHead = { _id: string; name: string; code?: string; gstRate: number; hsnSac?: string; refundable?: boolean; ledgerName?: string; active: boolean };
export type Instalment = { _id?: string; label: string; dueDate: string; lines: { feeHeadId: string; amount: number }[] };
export type LateFee = { mode: 'none' | 'flat' | 'per_day'; amount: number; graceDays: number; cap: number };
export type Structure = {
  _id: string;
  name: string;
  academicYear: string;
  classLevels: string[];
  appliesTo: 'all' | 'new_admissions';
  instalments: Instalment[];
  lateFee: LateFee;
  status: 'draft' | 'published' | 'archived';
  total: number;
  studentsBilled: number;
};
export type BillLine = { feeHeadId: string; name: string; amount: number; concession: number; gstRate: number; gst: number; total: number };
export type Bill = {
  _id: string;
  label: string;
  dueDate: string;
  lines: BillLine[];
  total: number;
  paid: number;
  waived: number;
  balance: number;
  lateFeeDue: number;
  overdue: boolean;
  status: 'open' | 'partial' | 'paid' | 'waived' | 'cancelled';
  note?: string;
};
export type Payment = {
  _id: string;
  receiptNumber: string;
  studentId: string;
  paidOn: string;
  mode: string;
  reference?: string;
  bank?: string;
  payerName?: string;
  amount: number;
  status: 'valid' | 'cancelled' | 'bounced';
  statusReason?: string;
  allocations: { demandId: string; label: string; amount: number; lateFee: number }[];
  student?: StudentLite | null;
};
export type Concession = { _id: string; studentId: string; academicYear: string; type: string; mode: 'percent' | 'amount'; value: number; feeHeadIds: string[]; reason?: string; active: boolean; student?: StudentLite | null };
export type Hold = { onHold: boolean; overdue: number; threshold: number; automatic: boolean; override: { action: string; reason: string; until?: string } | null };
export type Ledger = {
  student: StudentLite;
  summary: { billed: number; paid: number; balance: number; overdue: number; lateFeeDue: number };
  bills: Bill[];
  payments: Payment[];
  concessions: Concession[];
  entries: { date: string; kind: string; text: string; debit: number; credit: number; balance: number; paymentId?: string }[];
  hold?: Hold;
  online?: boolean;
};
export type Receipt = Payment & {
  student: StudentLite;
  school: { name: string; address: string; gstin: string; pan: string; footer: string };
  gst: { lines: { name: string; gstRate: number; taxable: number; gst: number; cgst: number; sgst: number }[]; gstTotal: number; gstin: string };
};
export type DuesRow = { studentId: string; balance: number; lateFee: number; bills: number; oldestDue: string; lastRemindedAt: string | null; student: StudentLite; contact: { firstName: string; lastName?: string; phone?: string } | null };
export type Settings = {
  legalName: string;
  address: string;
  gstin: string;
  stateCode: string;
  pan: string;
  receiptPrefix: string;
  receiptFooter: string;
  cashLedger: string;
  bankLedger: string;
  holdThreshold: number;
};
export type Summary = {
  collected: number;
  byMode: { _id: string; amount: number; count: number }[];
  byDay: { _id: string; amount: number }[];
  overdue: { amount: number; students: number };
  upcoming: { amount: number; students: number };
};

export const MODES: Record<string, string> = { cash: 'Cash', cheque: 'Cheque', dd: 'Demand draft', upi: 'UPI', card: 'Card', bank_transfer: 'Bank transfer', online: 'Online' };
export const CONCESSION_TYPES: Record<string, string> = {
  scholarship: 'Scholarship',
  sibling: 'Sibling',
  staff_ward: 'Staff ward',
  rte: 'RTE',
  merit: 'Merit',
  need_based: 'Need based',
  sports: 'Sports',
  other: 'Other',
};

const put = async <T,>(path: string, body: unknown) => (await axios.put(registrarUrl(path), body, { headers: registrarAuthHeaders() })).data as T;

export type OnlineToCheck = {
  _id: string;
  orderId: string;
  paymentId: string;
  amount: number;
  paidAt: string;
  note: string;
  student: { _id: string; name: string; admissionNumber?: string; classLabel?: string };
};

export const feesApi = {
  onlineToCheck: () => registrarGet<{ data: OnlineToCheck[] }>('/api/fees/online-to-check'),
  onlineRecord: (id: string) => registrarPost<{ data: { receiptId: string } }>(`/api/fees/online-to-check/${id}/record`),
  onlineRefunded: (id: string, note: string) => registrarPost<{ data: { status: string } }>(`/api/fees/online-to-check/${id}/refunded`, { note }),
  summary: (params: { from?: string; to?: string } = {}) => registrarGet<{ data: Summary }>('/api/fees/summary', params),
  gateway: () => registrarGet<{ data: { online: boolean } }>('/api/fees/gateway'),
  students: (search: string) => registrarGet<{ data: StudentLite[] }>('/api/fees/students', { search, limit: 10 }),
  classes: () => registrarGet<{ data: { _id: string; classLevel: string; section: string }[] }>('/api/fees/classes'),
  settings: () => registrarGet<{ data: Settings }>('/api/fees/settings'),
  saveSettings: (body: Partial<Settings>) => put<{ data: Settings }>('/api/fees/settings', body),
  heads: () => registrarGet<{ data: FeeHead[] }>('/api/fees/heads'),
  createHead: (body: Partial<FeeHead>) => registrarPost<{ data: FeeHead }>('/api/fees/heads', body),
  updateHead: (id: string, body: Partial<FeeHead>) => registrarPatch<{ data: FeeHead }>(`/api/fees/heads/${id}`, body),
  structures: (academicYear?: string) => registrarGet<{ data: Structure[] }>('/api/fees/structures', { academicYear }),
  createStructure: (body: Partial<Structure>) => registrarPost<{ data: Structure }>('/api/fees/structures', body),
  updateStructure: (id: string, body: Partial<Structure>) => registrarPatch<{ data: Structure }>(`/api/fees/structures/${id}`, body),
  applyStructure: (id: string) => registrarPost<{ data: { students: number; bills: number } }>(`/api/fees/structures/${id}/apply`),
  concessions: (params: { studentId?: string; academicYear?: string } = {}) => registrarGet<{ data: Concession[] }>('/api/fees/concessions', params),
  addConcession: (body: Partial<Concession>) => registrarPost<{ data: Concession & { updatedBills: number } }>('/api/fees/concessions', body),
  endConcession: (id: string) => registrarPost(`/api/fees/concessions/${id}/end`),
  siblings: () => registrarGet<{ data: StudentLite[][] }>('/api/fees/siblings'),
  applySiblings: (body: { academicYear: string; percent: number; feeHeadIds?: string[] }) => registrarPost<{ data: { families: number; added: number } }>('/api/fees/siblings/apply', body),
  addCharge: (body: { studentId: string; feeHeadId: string; amount: number; label?: string; dueDate?: string; academicYear?: string }) => registrarPost('/api/fees/charges', body),
  cancelBill: (id: string, reason: string) => registrarPost(`/api/fees/bills/${id}/cancel`, { reason }),
  waive: (id: string, body: { lateFeeOnly?: boolean; reason: string }) => registrarPost(`/api/fees/bills/${id}/waive`, body),
  payments: (params: Record<string, string | number | undefined>) =>
    registrarGet<{ data: { rows: Payment[]; page: number; pages: number; total: number; byMode: { _id: string; amount: number }[] } }>('/api/fees/payments', params),
  collect: (body: { studentId: string; amount: number; mode: string; paidOn?: string; reference?: string; bank?: string; payerName?: string; demandIds?: string[] }) =>
    registrarPost<{ data: Receipt }>('/api/fees/payments', body),
  receipt: (id: string) => registrarGet<{ data: Receipt }>(`/api/fees/payments/${id}`),
  voidPayment: (id: string, status: 'cancelled' | 'bounced', reason: string) => registrarPost(`/api/fees/payments/${id}/void`, { status, reason }),
  dues: (params: { classLevel?: string; section?: string; includeUpcoming?: string } = {}) =>
    registrarGet<{ data: { total: number; lateFees: number; students: number; rows: DuesRow[] } }>('/api/fees/dues', params),
  remind: (body: { studentIds?: string[]; classLevel?: string; section?: string }) =>
    registrarPost<{ data: { students: number; inApp: number; emails: number; skippedRecentlyReminded: number } }>('/api/fees/reminders', body),
  ledger: (studentId: string) => registrarGet<{ data: Ledger }>(`/api/fees/students/${studentId}/ledger`),
  setHold: (studentId: string, body: { action: 'hold' | 'release' | 'clear'; reason?: string; until?: string }) => registrarPost<{ data: Hold }>(`/api/fees/students/${studentId}/hold`, body),
  tally: async (from: string, to: string, format: 'xml' | 'csv') => {
    const res = await axios.get(registrarUrl('/api/fees/export/tally'), { headers: registrarAuthHeaders(), params: { from, to, format }, responseType: 'blob' });
    return res.data as Blob;
  },
};

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
