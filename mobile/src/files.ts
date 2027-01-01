import { API_URL } from '@web/config';
import { getMemoryAuthToken } from '@web/utils/authToken';
import { Native } from './native';

/** Every blob address the website makes, so a file can still be opened after the address is released. */
const blobs = new Map<string, Blob>();

export function trackBlobUrls(): void {
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (source: Blob | MediaSource) => {
    const url = create(source as Blob);
    if (source instanceof Blob) blobs.set(url, source);
    return url;
  };
  URL.revokeObjectURL = (url: string) => {
    blobs.delete(url);
    revoke(url);
  };
}

const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'application/zip': 'zip',
  'application/json': 'json',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** The phone picks a viewer by the file's ending, so a name without one gets it from the type. */
export function fileNameFor(name: string | undefined, type: string): string {
  const clean = (name || '').trim().replace(/[/\\:]/g, '_') || 'File';
  if (/\.[a-z0-9]{2,5}$/i.test(clean)) return clean;
  const extension = EXTENSIONS[type.split(';')[0].trim()];
  return extension ? `${clean}.${extension}` : clean;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.readAsDataURL(blob);
  });
}

export async function openBlob(blob: Blob, name?: string): Promise<void> {
  const fileName = fileNameFor(name || (blob instanceof File ? blob.name : ''), blob.type);
  await Native.openFile({ name: fileName, data: await toBase64(blob) });
}

export async function openBlobUrl(url: string, name?: string): Promise<void> {
  const blob = blobs.get(url.split('#')[0]);
  if (blob) await openBlob(blob, name);
}

export const knownBlob = (url: string): Blob | undefined => blobs.get(url.split('#')[0]);

/** Files on our own server need the person's sign-in, which the phone's browser doesn't have. */
export function isServerFile(url: string): boolean {
  return url.startsWith(`${API_URL}/api/`) || url.startsWith(`${API_URL}/uploads/`);
}

export async function fetchServerFile(url: string): Promise<Response> {
  const token = getMemoryAuthToken();
  const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error(`File request failed (${response.status})`);
  return response;
}

function nameFromResponse(response: Response, url: string): string {
  const header = response.headers.get('Content-Disposition') || '';
  const match = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(header);
  try {
    if (match) return decodeURIComponent(match[1] || match[2]);
  } catch {
    /* a badly written header still leaves the address to name the file */
  }
  const last = new URL(url).pathname.split('/').pop() || '';
  return last.includes('.') ? last : '';
}

export async function openServerFile(url: string, name?: string): Promise<void> {
  const response = await fetchServerFile(url);
  await openBlob(await response.blob(), name || nameFromResponse(response, url));
}
