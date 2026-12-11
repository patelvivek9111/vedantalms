import api from './api';
import { API_URL } from '../config';
import { getMemoryAuthToken } from '../utils/authToken';
import type { AsyncJobEnqueueResult, AsyncJobStatus } from '../types/grading';

export async function enqueueGradebookExport(
  courseId: string,
  options?: { gradingPeriodId?: string }
) {
  const body =
    options?.gradingPeriodId && options.gradingPeriodId !== 'all'
      ? { gradingPeriodId: options.gradingPeriodId }
      : undefined;
  const res = await api.post(`/grades/course/${courseId}/gradebook/export`, body);
  return res.data as { success: boolean; data: AsyncJobEnqueueResult };
}

export async function fetchJobStatus(jobId: string) {
  const res = await api.get(`/jobs/${jobId}`);
  return res.data as { success: boolean; data: AsyncJobStatus };
}

function resolveJobUrl(downloadPath: string): string {
  if (downloadPath.startsWith('http')) return downloadPath;
  const base = API_URL || '';
  return `${base}${downloadPath}`;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'gradebook-export.xlsx';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Download a job export using auth (Bearer + cookies).
 * Avoids window.open — popup blockers and missing Authorization headers were
 * causing "export completed" toasts with no file.
 */
export async function openJobDownload(downloadPath: string, fileName?: string | null) {
  const url = resolveJobUrl(downloadPath);
  const token = getMemoryAuthToken();
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(`Export download failed (${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^\";]+)/i);
  const fromHeader = match ? decodeURIComponent(match[1].replace(/"/g, '')) : null;
  triggerBlobDownload(blob, fromHeader || fileName || 'gradebook-export.xlsx');
}
