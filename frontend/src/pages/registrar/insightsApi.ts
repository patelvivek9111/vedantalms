import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';

export type Overview = {
  asOf: string;
  sections: { money: boolean; school: boolean };
  money?: {
    collectedToday: number;
    receiptsToday: number;
    collectedMonth: number;
    collectedYear: number;
    byMode: Record<string, number>;
    months: { month: string; amount: number }[];
    outstanding: number;
    overdue: number;
    overdueStudents: number;
  };
  students?: { enrolled: number; joinedThisYear: number; leftThisYear: number; byClass: { classLevel: string; count: number }[]; byGender: Record<string, number> };
  attendance?: {
    today: { percent: number | null; present: number; absent: number; classesMarked: number; classesTotal: number; notMarked: string[] };
    trend: { date: string; percent: number | null }[];
  };
  admissions?: { stages: Record<string, number>; total: number };
  welfare?: { openConcerns: number; seriousOpen: number; meritsMonth: number; sickRoomToday: number };
  campus?: { busRoutes: number; busSeats: number; busRiders: number; hostelBeds: number; hostelOccupied: number; overdueBooks: number; pendingPurchaseRequests: number; certificatesMonth: number };
};

export type ReportColumn = { key: string; label: string; money?: boolean };
export type ReportFilters = Partial<{ classLevel: string; section: string; status: string; gender: string; socialCategory: string; house: string; feeOverdueOnly: boolean; attendanceBelow: number | string; usesBus: string; inHostel: string }>;
export type ReportSpec = { columns: string[]; filters: ReportFilters; sort?: string; days?: number };
export type ReportResult = { columns: ReportColumn[]; rows: Record<string, string | number | null>[]; count: number; truncated: boolean; days: number };
export type SavedReport = ReportSpec & { _id: string; name: string; shared: boolean; createdBy: string; createdByName: string };

const b = '/api/sis/insights';
export const insightsApi = {
  overview: () => registrarGet<{ data: Overview }>(`${b}/overview`),
  fields: () => registrarGet<{ data: { columns: ReportColumn[]; filters: string[] } }>(`${b}/report-fields`),
  run: (spec: ReportSpec) => registrarPost<{ data: ReportResult }>(`${b}/report`, spec),
  csv: async (spec: ReportSpec) => (await axios.post(registrarUrl(`${b}/report.csv`), spec, { headers: registrarAuthHeaders(), responseType: 'text' })).data as string,
  saved: () => registrarGet<{ data: SavedReport[] }>(`${b}/reports`),
  save: (id: string | undefined, body: ReportSpec & { name: string; shared: boolean }) => (id ? registrarPatch<{ data: SavedReport }>(`${b}/reports/${id}`, body) : registrarPost<{ data: SavedReport }>(`${b}/reports`, body)),
  remove: async (id: string) => (await axios.delete(registrarUrl(`${b}/reports/${id}`), { headers: registrarAuthHeaders() })).data,
};

export const STAGE_TEXT: Record<string, string> = {
  enquiry: 'Enquiry',
  applied: 'Applied',
  test_scheduled: 'Test booked',
  under_review: 'Under review',
  offered: 'Offered',
  accepted: 'Accepted',
  enrolled: 'Enrolled',
  waitlisted: 'Waitlisted',
  rejected: 'Not admitted',
  withdrawn: 'Withdrawn',
};
export const MODE_TEXT: Record<string, string> = { cash: 'Cash', cheque: 'Cheque', dd: 'DD', upi: 'UPI', card: 'Card', bank_transfer: 'Bank transfer', online: 'Online' };
export const inr = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
