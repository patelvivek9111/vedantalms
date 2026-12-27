import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';

export type MiniStudent = { _id: string; firstName: string; lastName?: string; admissionNumber: string; classLevel?: string; section?: string };
export const MEALS = ['breakfast', 'lunch', 'snacks', 'dinner'] as const;
export const MEAL_TEXT: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', snacks: 'Snacks', dinner: 'Dinner' };
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type Room = { _id?: string; number: string; floor: string; beds: number };
export type Hostel = {
  _id: string;
  name: string;
  gender: 'boys' | 'girls' | 'mixed';
  wardenName: string;
  wardenPhone: string;
  rooms: Room[];
  menu: { day: number; meal: string; items: string }[];
  roomFee: number;
  messFee: number;
  active: boolean;
  beds?: number;
  occupied?: number;
};
export type RoomBeds = { hostel: Hostel; rooms: (Omit<Room, 'beds'> & { _id: string; beds: { bed: number; allocationId: string | null; student: MiniStudent | null; away: boolean }[] })[] };
export type OutPass = { _id: string; studentId: string; student: MiniStudent | null; from: string; to: string; reason: string; goingWith?: string; status: 'requested' | 'approved' | 'rejected' | 'out' | 'returned'; requestedByParent: boolean };

export type Book = { _id: string; title: string; authors: string; isbn: string; publisher: string; year: number | null; subject: string; language: string; price?: number; copies?: { _id: string; accession: string; shelf: string; status: string }[]; total: number; available: number };
export type Loan = {
  _id: string;
  title: string;
  accession: string;
  student: MiniStudent | null;
  staffName: string;
  issuedAt: string;
  dueAt: string;
  returnedAt: string | null;
  renewals: number;
  lost: boolean;
  fine: number;
  fineSoFar: number;
  finePaid: boolean;
  fineWaivedReason: string;
};
export type LibraryRules = { loanDays: number; maxLoans: number; staffMaxLoans: number; finePerDay: number; maxRenewals: number };

export type Item = { _id: string; name: string; category: string; unit: string; location: string; stock: number; reorderLevel: number };
export type Asset = { _id: string; tag: string; name: string; category: string; location: string; assignedTo: string; serialNumber: string; vendor: string; purchaseDate: string | null; cost: number; warrantyUntil: string | null; status: 'in_use' | 'in_store' | 'repair' | 'disposed'; notes: string };
export const ASSET_STATUS: Record<string, string> = { in_use: 'In use', in_store: 'In store', repair: 'Under repair', disposed: 'Disposed' };
export type PurchaseRequest = {
  _id: string;
  number: string;
  title: string;
  reason: string;
  lines: { itemId: string | null; name: string; qty: number; unitCost: number }[];
  total: number;
  status: 'pending' | 'approved' | 'rejected' | 'ordered' | 'received';
  decisionNote: string;
  vendor: string;
  requestedByName: string;
  decidedByName: string;
  createdAt: string;
};
export const PR_STATUS: Record<string, string> = { pending: 'Waiting for approval', approved: 'Approved', rejected: 'Not approved', ordered: 'Ordered', received: 'Received' };

export type ChildCampus = {
  hostel: null | { name: string; wardenName: string; wardenPhone: string; room: string; bed: number; todayMenu: { meal: string; items: string }[]; leaves: { _id: string; from: string; to: string; reason: string; status: string }[] };
  library: { _id: string; title: string; dueAt: string; returnedAt: string | null; fine: number }[];
};

const put = async <T,>(path: string, body: unknown) => (await axios.put(registrarUrl(path), body, { headers: registrarAuthHeaders(), withCredentials: true })).data as T;

const s = '/api/sis';
export const campusApi = {
  hostels: () => registrarGet<{ data: Hostel[] }>(`${s}/hostels`),
  saveHostel: (id: string | undefined, body: Partial<Hostel>) => (id ? registrarPatch<{ data: Hostel }>(`${s}/hostels/${id}`, body) : registrarPost<{ data: Hostel }>(`${s}/hostels`, body)),
  rooms: (id: string) => registrarGet<{ data: RoomBeds }>(`${s}/hostels/${id}/rooms`),
  giveBed: (body: { studentId: string; hostelId: string; roomId: string; bed: number }) => registrarPost(`${s}/hostel/beds`, body),
  freeBed: (id: string) => registrarPost(`${s}/hostel/beds/${id}/free`),
  outPasses: (status?: string) => registrarGet<{ data: OutPass[] }>(`${s}/hostel/out-passes`, { status }),
  addOutPass: (body: Record<string, unknown>) => registrarPost<{ data: OutPass }>(`${s}/hostel/out-passes`, body),
  moveOutPass: (id: string, step: 'approve' | 'reject' | 'out' | 'back') => registrarPost<{ data: OutPass }>(`${s}/hostel/out-passes/${id}`, { step }),

  libraryRules: () => registrarGet<{ data: LibraryRules }>(`${s}/library/settings`),
  saveLibraryRules: (body: Partial<LibraryRules>) => put<{ data: LibraryRules }>(`${s}/library/settings`, body),
  books: (q: string) => registrarGet<{ data: Book[] }>(`${s}/library/books`, { q }),
  saveBook: (id: string | undefined, body: Record<string, unknown>) => (id ? registrarPatch<{ data: Book }>(`${s}/library/books/${id}`, body) : registrarPost<{ data: Book }>(`${s}/library/books`, body)),
  addCopies: (id: string, count: number, shelf = '') => registrarPost<{ data: Book }>(`${s}/library/books/${id}/copies`, { count, shelf }),
  issue: (body: { accession: string; admissionNumber?: string; staffUserId?: string; ignoreFine?: boolean }) => registrarPost<{ data: Loan & { borrower: string } }>(`${s}/library/issue`, body),
  returnBook: (accession: string, lost = false) => registrarPost<{ data: Loan }>(`${s}/library/return`, { accession, lost }),
  renew: (id: string) => registrarPost<{ data: Loan }>(`${s}/library/loans/${id}/renew`),
  fine: (id: string, body: { paid?: boolean; waiveReason?: string }) => registrarPost<{ data: Loan }>(`${s}/library/loans/${id}/fine`, body),
  loans: (view: 'out' | 'overdue' | 'fines') => registrarGet<{ data: Loan[] }>(`${s}/library/loans`, { view }),
  myLibrary: () => registrarGet<{ data: { loans: Loan[]; rules: LibraryRules } }>(`${s}/library/me`),

  items: (params: { q?: string; low?: string } = {}) => registrarGet<{ data: Item[] }>(`${s}/stores/items`, params),
  saveItem: (id: string | undefined, body: Record<string, unknown>) => (id ? registrarPatch<{ data: Item }>(`${s}/stores/items/${id}`, body) : registrarPost<{ data: Item }>(`${s}/stores/items`, body)),
  moveStock: (id: string, body: { qty: number; kind: 'received' | 'issued' | 'adjusted'; note?: string }) => registrarPost<{ data: Item }>(`${s}/stores/items/${id}/move`, body),
  assets: (params: { q?: string; status?: string } = {}) => registrarGet<{ data: { rows: Asset[]; totalCost: number; count: number } }>(`${s}/stores/assets`, params),
  saveAsset: (id: string | undefined, body: Record<string, unknown>) => (id ? registrarPatch<{ data: Asset }>(`${s}/stores/assets/${id}`, body) : registrarPost<{ data: Asset }>(`${s}/stores/assets`, body)),
  requests: (status?: string) => registrarGet<{ data: PurchaseRequest[] }>(`${s}/stores/requests`, { status }),
  createRequest: (body: Record<string, unknown>) => registrarPost<{ data: PurchaseRequest }>(`${s}/stores/requests`, body),
  moveRequest: (id: string, body: { step: 'approve' | 'reject' | 'order' | 'receive'; note?: string; vendor?: string }) => registrarPost<{ data: PurchaseRequest }>(`${s}/stores/requests/${id}`, body),
};

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const who = (s?: { firstName?: string; lastName?: string } | null) => [s?.firstName, s?.lastName].filter(Boolean).join(' ');
