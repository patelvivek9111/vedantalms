import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from '../registrar/registrarApi';

type Data<T> = { success: boolean; data: T };
const put = async <T>(path: string, body: unknown) => (await axios.put(registrarUrl(path), body, { headers: registrarAuthHeaders() })).data as Data<T>;
const get = <T>(path: string, params?: Record<string, string | number | undefined>) => registrarGet<Data<T>>(path, params);
const post = <T>(path: string, body?: unknown) => registrarPost<Data<T>>(path, body);
const patch = <T>(path: string, body?: unknown) => registrarPatch<Data<T>>(path, body);

/** Rupees from paise, Indian grouping. */
export const inr = (p: number | null | undefined) => (p === null || p === undefined ? '' : `${p < 0 ? '-' : ''}₹${(Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);
/** Paise from a rupee amount typed in a box ("12,500.50" → 1250050). */
export const toPaise = (v: string) => Math.round(Number(String(v).replace(/[,₹\s]/g, '')) * 100) || 0;
export const rupees = (p: number | null | undefined) => (p ? String(p / 100) : '');
export const iso = (d?: string | null) => (d ? String(d).slice(0, 10) : '');
export const today = () => new Date().toISOString().slice(0, 10);
export const thisMonth = () => new Date().toISOString().slice(0, 7);
export const fyOf = (d = new Date()) => {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
};
export const fullName = (s?: { firstName?: string; lastName?: string } | null) => [s?.firstName, s?.lastName].filter(Boolean).join(' ');

// ═════════ HR ═════════

export type Staff = {
  _id: string;
  userId?: string | null;
  employeeCode: string;
  firstName: string;
  lastName?: string;
  gender?: string;
  dateOfBirth?: string | null;
  phone?: string;
  email?: string;
  designation?: string;
  department?: string;
  staffType?: 'teaching' | 'non_teaching';
  employment?: string;
  joiningDate?: string | null;
  leavingDate?: string | null;
  status: 'active' | 'left';
  qualifications?: string;
  experienceYears?: number;
  address?: string;
  emergencyContact?: { name?: string; phone?: string };
  ids?: { pan?: string; aadhaarLast4?: string; uan?: string; esiNumber?: string };
  bank?: { accountName?: string; accountNumber?: string; ifsc?: string; bankName?: string };
  documents?: { _id: string; type: string; status: 'pending' | 'received' | 'verified'; note?: string }[];
};
export type LeaveType = { code: string; name: string; daysPerYear: number; paid: boolean; active: boolean };
export type HrSettings = { leaveTypes: LeaveType[]; weeklyOff: number[]; holidays: { date: string; name: string }[]; appraisalCriteria: { name: string; weight: number }[]; documentTypes: string[] };
export type RegisterRow = { staff: Staff; status: string; inTime: string; outTime: string; note: string; onLeave: boolean };
export type Leave = { _id: string; staffId: string; staff?: Staff | null; typeCode: string; from: string; to: string; halfDay: boolean; days: number; reason: string; status: 'requested' | 'approved' | 'rejected' | 'cancelled'; decisionNote?: string };
export type Balances = { year: string; types: { code: string; name: string; paid: boolean; allowed: number; used: number; pending: number; left: number | null }[] };
export type Appraisal = {
  _id: string;
  staffId: string;
  staff?: Staff | null;
  year: string;
  criteria: { _id: string; name: string; weight: number; self: number | null; reviewer: number | null; comment: string }[];
  selfNote: string;
  reviewerNote: string;
  goals: string;
  status: 'self_review' | 'with_reviewer' | 'shared';
  score: number | null;
};
export type MonthDays = { workingDays: number; present: number; paidLeave: number; unpaidLeave: number; absent: number; halfDays: number; unrecordedLeave: number; lopDays: number; paidDays: number };
export type MyOverview = { staff: Staff; balances: Balances; month: string; attendance: MonthDays; leave: Leave[]; appraisal: Appraisal | null };

export const REGISTER_STATUS: Record<string, string> = { present: 'Present', absent: 'Absent', half_day: 'Half day', leave: 'On leave', on_duty: 'On duty', holiday: 'Holiday' };
export const LEAVE_STATUS: Record<string, string> = { requested: 'Waiting', approved: 'Approved', rejected: 'Not approved', cancelled: 'Cancelled' };
export const APPRAISAL_STATUS: Record<string, string> = { self_review: 'Self-review', with_reviewer: 'With the reviewer', shared: 'Shared' };
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const hrApi = {
  me: (month?: string) => get<MyOverview>('/api/hr/me', { month }),
  settings: () => get<HrSettings>('/api/hr/settings'),
  saveSettings: (body: Partial<HrSettings>) => put<HrSettings>('/api/hr/settings', body),
  list: (params: { q?: string; status?: string } = {}) => get<Staff[]>('/api/hr/staff', params),
  get: (id: string) => get<Staff>(`/api/hr/staff/${id}`),
  create: (body: Partial<Staff>) => post<Staff>('/api/hr/staff', body),
  update: (id: string, body: Partial<Staff> & { ids?: Record<string, string>; bank?: Record<string, string> }) => patch<Staff>(`/api/hr/staff/${id}`, body),
  fromLogins: () => post<{ added: number }>('/api/hr/staff/from-logins'),
  setDocument: (id: string, body: { type: string; status: string; note?: string }) => post<Staff>(`/api/hr/staff/${id}/documents`, body),
  month: (id: string, month: string) => get<MonthDays>(`/api/hr/staff/${id}/month`, { month }),
  register: (date: string) => get<{ date: string; holiday: string; saved: boolean; rows: RegisterRow[] }>('/api/hr/register', { date }),
  saveRegister: (date: string, entries: { staffId: string; status: string; inTime?: string; outTime?: string; note?: string }[]) => put<{ saved: number; counts: Record<string, number> }>('/api/hr/register', { date, entries }),
  leave: (params: { status?: string; mine?: string } = {}) => get<Leave[]>('/api/hr/leave', params),
  requestLeave: (body: { typeCode: string; from: string; to?: string; halfDay?: boolean; reason: string; staffId?: string }) => post<Leave>('/api/hr/leave', body),
  decideLeave: (id: string, status: string, note?: string) => post<Leave>(`/api/hr/leave/${id}`, { status, note }),
  appraisals: (year?: string) => get<Appraisal[]>('/api/hr/appraisals', { year }),
  startAppraisals: (year: string) => post<{ year: string; started: number }>('/api/hr/appraisals/start', { year }),
  saveAppraisal: (id: string, body: Record<string, unknown>) => patch<Appraisal>(`/api/hr/appraisals/${id}`, body),
};

// ═════════ Payroll ═════════

export type Component = { code: string; name: string; kind: 'earning' | 'deduction'; amount: number; pfWage?: boolean; esiWage?: boolean; prorate?: boolean };
export type Structure = { _id: string; staffId: string | null; name?: string; effectiveFrom?: string; components: Component[]; pfMember: boolean; esiMember: boolean; ptApplies: boolean; taxRegime: 'new' | 'old'; declaredDeductions: number };
export type Slab = { upTo: number | null; amount: number; febAmount?: number | null };
export type PayrollSettings = {
  pf: { enabled: boolean; wageCeiling: number; epsCeiling: number; employeeRate: number; employerRate: number; epsRate: number; capAtCeiling: boolean };
  esi: { enabled: boolean; wageLimit: number; employeeRate: number; employerRate: number; lowWageDaily: number };
  pt: { state: string; slabs: Slab[]; womenSlabs: Slab[] };
  tds: { enabled: boolean };
  employer: { pfCode?: string; esiCode?: string; tan?: string; pan?: string };
  bank: { debitAccount?: string; ifsc?: string; name?: string };
};
export type Run = { _id: string; month: string; status: 'draft' | 'locked' | 'paid'; totals: { count: number; gross: number; deductions: number; net: number; employerPf: number; employerEsi: number; tds: number; pt: number }; paidOn?: string; paymentRef?: string };
export type Payslip = {
  _id: string;
  runId: string;
  staffId: string;
  month: string;
  staff: { employeeCode: string; name: string; designation?: string; department?: string; pan?: string; uan?: string; bankAccount?: string; ifsc?: string; bankName?: string };
  days: { working: number; paid: number; lop: number; unrecordedLeave?: number };
  earnings: { code: string; name: string; full: number; amount: number }[];
  deductions: { code: string; name: string; amount: number }[];
  adjustments: { name: string; kind: 'earning' | 'deduction'; amount: number }[];
  statutory: { pfEmployee?: number; pfEmployer?: number; epsEmployer?: number; esiEmployee?: number; esiEmployer?: number; pt?: number; tds?: number; tdsOverride?: number | null; annualTaxable?: number; annualTax?: number; regime?: string };
  gross: number;
  totalDeductions: number;
  net: number;
  onHold: boolean;
  note?: string;
};
export type Letterhead = { name: string; address: string; logo: string };
export type PayFile = { filename: string; text: string; missing: string[] };

export const PT_STATES: Record<string, string> = { maharashtra: 'Maharashtra', karnataka: 'Karnataka', gujarat: 'Gujarat', telangana: 'Telangana', andhra_pradesh: 'Andhra Pradesh', west_bengal: 'West Bengal', none: 'No professional tax' };

export const payrollApi = {
  settings: () => get<{ settings: PayrollSettings; ptPresets: string[] }>('/api/hr/payroll/settings'),
  saveSettings: (body: Record<string, unknown>) => put<PayrollSettings>('/api/hr/payroll/settings', body),
  suggest: (gross: number) => get<Component[]>('/api/hr/payroll/suggest', { gross }),
  structures: () => get<{ templates: Structure[]; staff: { staff: Staff; structure: Structure | null; monthlyGross: number }[] }>('/api/hr/payroll/structures'),
  history: (staffId: string) => get<Structure[]>('/api/hr/payroll/structures', { staffId }),
  saveStructure: (body: Partial<Structure> & { effectiveFrom?: string }) => post<Structure>('/api/hr/payroll/structures', body),
  runs: () => get<Run[]>('/api/hr/payroll/runs'),
  start: (month: string) => post<{ run: Run; skipped: { staffId: string; name: string; reason: string }[] }>('/api/hr/payroll/runs', { month }),
  run: (id: string) => get<{ run: Run; payslips: Payslip[] }>(`/api/hr/payroll/runs/${id}`),
  adjust: (id: string, body: Record<string, unknown>) => patch<Payslip>(`/api/hr/payroll/payslips/${id}`, body),
  lock: (id: string) => post<Run>(`/api/hr/payroll/runs/${id}/lock`),
  paid: (id: string, body: { paidOn: string; reference: string }) => post<Run>(`/api/hr/payroll/runs/${id}/paid`, body),
  file: (id: string, kind: 'bank-file' | 'pf-file' | 'esi-file' | 'register-file') => get<PayFile>(`/api/hr/payroll/runs/${id}/${kind}`),
  mine: () => get<Payslip[]>('/api/hr/payslips/mine'),
  letterhead: () => get<Letterhead>('/api/hr/payslips/letterhead'),
};

// ═════════ Books ═════════

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type LedgerAccount = { _id: string; code: string; name: string; type: AccountType; group: string; key: string; isBank: boolean; openingBalance: number; active: boolean; balance?: number };
export type JLine = { _id?: string; accountId: string; debit: number; credit: number; note?: string; account?: { code: string; name: string } | null };
export type Voucher = { _id: string; number: string; date: string; kind: string; narration: string; lines: JLine[]; total: number; source: { type: string; id: string }; reversalOf?: string | null; reversedBy?: string | null };
export type Expense = { _id: string; number: string; date: string; vendor: string; vendorGstin?: string; billNumber?: string; accountId: string; amount: number; gstRate: number; gst: number; claimGst: boolean; tdsDeducted: number; paidFrom: string; mode: string; reference?: string; note?: string; status: 'posted' | 'cancelled' };
export type ReportRow = { accountId: string; code: string; name: string; group?: string; amount: number; budget?: number | null };
export type StatementLine = { _id: string; date: string; description: string; reference: string; amount: number; balance: number | null };
export type BookLine = { journalId: string; lineId: string; date: string; number: string; narration: string; note: string; amount: number };
export type Rec = { banks: { _id: string; code: string; name: string }[]; bank: { _id: string; code: string; name: string }; bookBalance: number; statementBalance: number | null; statementDate: string | null; matchedCount: number; unmatchedStatement: StatementLine[]; unmatchedBook: BookLine[] };
export type AuditChecks = {
  fees: { receipts: number; collected: number; missingReceipts: string[]; missingCount: number; voidNotReversed: string[] };
  payroll: { lockedMonths: number; missingPayroll: string[] };
  trialBalance: { debit: number; credit: number; balanced: boolean };
  manualVouchers: { by: string; count: number; total: number }[];
  reversals: number;
  closedUpTo: string | null;
  allClear: boolean;
};
export type BooksSettings = { booksFrom: string | null; closedUpTo: string | null; autoPost: boolean; gstin: string };
export const TYPE_TEXT: Record<AccountType, string> = { asset: 'Asset', liability: 'Liability', equity: 'Fund', income: 'Income', expense: 'Expense' };
export const SOURCE_TEXT: Record<string, string> = { manual: 'Entered by hand', fee_receipt: 'Fee receipt', fee_receipt_void: 'Receipt cancelled', payroll: 'Payroll', salary_payment: 'Salaries paid', expense: 'Bill', reversal: 'Reversal', bank_statement: 'From bank statement', opening: 'Opening' };

const csvGet = async (path: string, params?: Record<string, string | undefined>) => (await axios.get(registrarUrl(path), { headers: registrarAuthHeaders(), params, responseType: 'text' })).data as string;

export const booksApi = {
  settings: () => get<BooksSettings>('/api/accounts/settings'),
  saveSettings: (body: Partial<BooksSettings>) => put<BooksSettings>('/api/accounts/settings', body),
  chart: (balances = false) => get<LedgerAccount[]>('/api/accounts/chart', { balances: balances ? '1' : undefined }),
  saveAccount: (body: Partial<LedgerAccount>) => (body._id ? patch<LedgerAccount>(`/api/accounts/chart/${body._id}`, body) : post<LedgerAccount>('/api/accounts/chart', body)),
  ledger: (id: string, from?: string, to?: string) => get<{ account: LedgerAccount; opening: number; closing: number; rows: { journalId: string; date: string; number: string; narration: string; against: string; debit: number; credit: number; balance: number; reversed: boolean }[] }>(`/api/accounts/chart/${id}/ledger`, { from, to }),
  vouchers: (params: Record<string, string | undefined> = {}) => get<{ rows: Voucher[]; total: number; page: number; pages: number }>('/api/accounts/vouchers', params),
  createVoucher: (body: { date: string; kind: string; narration: string; lines: JLine[] }) => post<Voucher>('/api/accounts/vouchers', body),
  reverse: (id: string, reason: string) => post<Voucher>(`/api/accounts/vouchers/${id}/reverse`, { reason }),
  trialBalance: (to?: string) => get<{ rows: (ReportRow & { type: AccountType; debit: number; credit: number })[]; debit: number; credit: number; balanced: boolean }>('/api/accounts/reports/trial-balance', { to }),
  incomeExpenditure: (params: { from?: string; to?: string; year?: string }) => get<{ income: ReportRow[]; expense: ReportRow[]; totalIncome: number; totalExpense: number; surplus: number }>('/api/accounts/reports/income-expenditure', params),
  balanceSheet: (to?: string) => get<{ assets: ReportRow[]; liabilities: ReportRow[]; funds: ReportRow[]; surplus: number; totalAssets: number; totalLiabilities: number; balanced: boolean }>('/api/accounts/reports/balance-sheet', { to }),
  dayBook: (date: string) => get<{ entries: Voucher[]; total: number }>('/api/accounts/reports/day-book', { date }),
  gst: (from: string, to: string) => get<{ output: { rate: number; taxable: number; gst: number }[]; input: { rate: number; taxable: number; gst: number; claimable: number; bills: number }[]; outputGst: number; claimableInput: number; payable: number; note: string }>('/api/accounts/reports/gst', { from, to }),
  audit: (from: string, to: string) => get<AuditChecks>('/api/accounts/reports/audit', { from, to }),
  csv: (report: string, params?: Record<string, string | undefined>) => csvGet(`/api/accounts/reports/${report}.csv`, params),
  budgets: (year: string) => get<{ accountId: string; amount: number }[]>('/api/accounts/budgets', { year }),
  saveBudgets: (year: string, lines: { accountId: string; amount: number | null }[]) => put<{ accountId: string; amount: number }[]>('/api/accounts/budgets', { year, lines }),
  expenses: (params: Record<string, string | undefined> = {}) => get<{ rows: Expense[]; total: number }>('/api/accounts/expenses', params),
  createExpense: (body: Record<string, unknown>) => post<Expense>('/api/accounts/expenses', body),
  cancelExpense: (id: string, reason: string) => post<Expense>(`/api/accounts/expenses/${id}/cancel`, { reason }),
  bank: (bankAccountId?: string) => get<Rec>('/api/accounts/bank', { bankAccountId }),
  importStatement: (bankAccountId: string, csv: string) => post<{ added: number; skipped: number; matched: number; problems: string[] }>('/api/accounts/bank/statement', { bankAccountId, csv }),
  match: (id: string, lineId: string) => post<{ ok: boolean }>(`/api/accounts/bank/lines/${id}/match`, { lineId }),
  postFromStatement: (id: string, accountId: string, narration?: string) => post<Voucher>(`/api/accounts/bank/lines/${id}/post`, { accountId, narration }),
  postMissing: () => post<{ receipts: number; cancelled: number; payroll: number; salaryPayments: number }>('/api/accounts/post-missing'),
};
