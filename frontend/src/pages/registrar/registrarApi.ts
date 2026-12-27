import axios from 'axios';
import { API_URL } from '../../config';
import { getAuthHeaders } from '../../utils/authToken';

export function registrarAuthHeaders() {
  return getAuthHeaders();
}

export function registrarUrl(path: string) {
  return `${API_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function registrarGet<T = unknown>(path: string, params?: Record<string, string | number | undefined>) {
  const res = await axios.get(registrarUrl(path), {
    headers: registrarAuthHeaders(),
    params,
    withCredentials: true,
  });
  return res.data as T;
}

export async function registrarPost<T = unknown>(path: string, body?: unknown) {
  const res = await axios.post(registrarUrl(path), body ?? {}, {
    headers: registrarAuthHeaders(),
    withCredentials: true,
  });
  return res.data as T;
}

export async function registrarPatch<T = unknown>(path: string, body?: unknown) {
  const res = await axios.patch(registrarUrl(path), body ?? {}, {
    headers: registrarAuthHeaders(),
    withCredentials: true,
  });
  return res.data as T;
}

export function downloadCsv(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadPdfBase64(base64: string, filename: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadRegistrarJobFile(jobId: string, token: string, fallbackName = 'download.bin') {
  const res = await axios.get(registrarUrl(`/api/registrar/jobs/${jobId}/download`), {
    headers: registrarAuthHeaders(),
    params: { token },
    responseType: 'blob',
  });
  const disposition = String(res.headers['content-disposition'] || '');
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = match?.[1] || fallbackName;
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type AcademicTerm = {
  _id: string;
  name: string;
  code: string;
  termType?: string;
  status?: string;
  startDate?: string | null;
  endDate?: string | null;
  enrollmentOpenDate?: string | null;
  enrollmentCloseDate?: string | null;
  gradingPeriodCloseDate?: string | null;
  finalizeDeadline?: string | null;
  academicYearLabel?: string;
  legacyTermLabel?: string;
  legacyYear?: number | null;
  sisTermCode?: string;
  isDefault?: boolean;
};
