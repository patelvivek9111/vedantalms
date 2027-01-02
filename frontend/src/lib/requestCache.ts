import { AxiosHeaders, type AxiosAdapter, type AxiosInstance, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { resolveInstitutionCodeFromLocation } from '../utils/institutionSession';

/**
 * Keeps the last answer of each read for a short while, so that a page does not wait for
 * something this tab has only just loaded.
 *
 * - Two parts of a page that ask for the same thing at the same time share one request.
 * - Opening a page again within FRESH_MS uses the answers from last time. Only the first ask of
 *   each page visit does: asking again on the same page is a refresh, and goes to the server.
 * - Anything that changes data (any request that is not a read), here or in another tab, empties it.
 *   Code that writes with plain fetch() has to call clearRequestCache() itself.
 * - Answers are kept in memory only, per sign-in and school. They go when the tab closes.
 */
export const FRESH_MS = 30_000;
/** How long an old copy may be shown while the new one is on its way. */
export const STALE_MS = 10 * 60_000;
/** The same ask from two parts of one page, a moment apart. */
const SAME_LOAD_MS = 3_000;
/** The server works out totals just after a change, so answers from then are not kept. */
const SETTLE_MS = 5_000;
const MAX_ENTRIES = 250;
const MAX_CHARS = 1_500_000;

/** Live, one-time or security-related answers, and lists that React Query already looks after. */
const NEVER =
  /\/api\/(auth|tenant|jobs|quizwave|docviewer|files|upload|support|payments|public|app|inbox|notifications|student-activation|platform|ops)(\/|\?|$)|\/(circulars\/inbox|quiz\/|peer-reviews|live|track|download|export|stream|draft)/;

/** Writes that no remembered answer depends on. */
const CHANGES_NOTHING_KEPT = /\/api\/(app|inbox|notifications|docviewer|support)(\/|\?|$)/;
/** Signing in, or marking something read: old answers go, but the next ones are good to keep straight away. */
const SETTLED_AT_ONCE = /\/api\/auth\/|\/mark-read(\?|$)/;
const FINISHED_JOB = /"status"\s*:\s*"(completed|failed)"/;

type Entry = { at: number; response: AxiosResponse };

const entries = new Map<string, Entry>();
const inFlight = new Map<string, Promise<AxiosResponse>>();
const askedThisVisit = new Set<string>();
let visit = '';
let generation = 0;
let keepFrom = 0;

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('mysl8te-data-changed');
if (channel) channel.onmessage = () => empty();

function empty(settleMs = SETTLE_MS) {
  generation += 1;
  keepFrom = Math.max(keepFrom, Date.now() + settleMs);
  entries.clear();
  inFlight.clear();
}

/** Forget everything, here and in other tabs. Runs by itself whenever data is changed or the person changes. */
export function clearRequestCache(settleMs = SETTLE_MS) {
  empty(settleMs);
  channel?.postMessage('changed');
}

function fullUrl(config: InternalAxiosRequestConfig): string {
  const url = config.url || '';
  if (/^https?:\/\//i.test(url) || !config.baseURL) return url;
  return `${config.baseURL.replace(/\/$/, '')}/${url.replace(/^\//, '')}`;
}

function keyOf(config: InternalAxiosRequestConfig): string | null {
  if (config.signal || config.cancelToken || config.onDownloadProgress) return null;
  if (config.responseType && config.responseType !== 'json') return null;
  const full = fullUrl(config);
  if (!/(^|\/)api\//.test(full) || NEVER.test(full)) return null;
  const params = config.params ? JSON.stringify(config.params) : '';
  const headers = AxiosHeaders.from(config.headers);
  // Only some of our calls name the school; the rest get it from the same sign-in.
  const school = headers.get('X-Account-Code') ?? resolveInstitutionCodeFromLocation() ?? '';
  return [full, params, headers.get('Authorization') || '', school].join('\n');
}

type MaybePrefetch = { prefetch?: boolean };

/** Request settings for something loaded ahead: it does not count as the page's own first ask. */
export const markPrefetch = () => ({ prefetch: true }) as Record<string, unknown>;

/** Nobody is waiting for a request that was loaded ahead, so its failure must not send anyone to sign in. */
export const isPrefetch = (config: unknown) => (config as MaybePrefetch | undefined)?.prefetch === true;

/** The body is still text here, so every caller gets its own copy when axios parses it. */
const answer = (response: AxiosResponse, config: InternalAxiosRequestConfig): AxiosResponse => ({
  ...response,
  headers: AxiosHeaders.from(response.headers as AxiosHeaders),
  config,
});

function remember(key: string, response: AxiosResponse) {
  if (response.status !== 200 || typeof response.data !== 'string' || response.data.length > MAX_CHARS) return;
  entries.delete(key);
  entries.set(key, { at: Date.now(), response });
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
}

function withCache(send: AxiosAdapter): AxiosAdapter {
  return async (config) => {
    const method = (config.method || 'get').toLowerCase();
    if (method !== 'get') {
      if (method === 'head' || method === 'options') return send(config);
      const url = fullUrl(config);
      if (CHANGES_NOTHING_KEPT.test(url)) return send(config);
      const settleMs = SETTLED_AT_ONCE.test(url) ? 0 : SETTLE_MS;
      clearRequestCache(settleMs);
      try {
        return await send(config);
      } finally {
        clearRequestCache(settleMs);
      }
    }
    const key = keyOf(config);
    if (!key) {
      const response = await send(config);
      // Work the server did in the background has just changed something.
      if (/\/api\/jobs\//.test(fullUrl(config)) && FINISHED_JOB.test(String(response.data))) clearRequestCache(0);
      return response;
    }

    if (visit !== window.location.pathname) {
      visit = window.location.pathname;
      askedThisVisit.clear();
    }
    const ahead = (config as MaybePrefetch).prefetch === true;
    const firstAsk = ahead || !askedThisVisit.has(key);
    if (!ahead) askedThisVisit.add(key);

    const entry = entries.get(key);
    const age = entry ? Date.now() - entry.at : Infinity;
    if (entry && (age < SAME_LOAD_MS || (firstAsk && age < FRESH_MS))) return answer(entry.response, config);

    const running = inFlight.get(key);
    if (running) return answer(await running, config);

    const startedIn = generation;
    const startedAt = Date.now();
    const request = send(config);
    inFlight.set(key, request);
    try {
      const response = await request;
      if (generation === startedIn && startedAt >= keepFrom) remember(key, response);
      return answer(response, config);
    } finally {
      if (inFlight.get(key) === request) inFlight.delete(key);
    }
  };
}

const ready = new WeakSet<object>();

export function installRequestCache(client: AxiosInstance, getAdapter?: (adapter: never) => AxiosAdapter) {
  // Tests replace axios with a stand-in that has no adapters.
  if (!client?.defaults?.adapter || typeof getAdapter !== 'function' || ready.has(client.defaults)) return;
  client.defaults.adapter = withCache(getAdapter(client.defaults.adapter as never));
  ready.add(client.defaults);
}

/**
 * Show the last copy at once, then the new one when it arrives.
 * `show` runs once, or twice when the new answer is different; the promise settles with the new answer, or fails if that failed.
 */
export async function loadShowingLast<T>(
  client: AxiosInstance,
  url: string,
  show: (data: T, isLast: boolean) => void,
  config: Record<string, unknown> = {}
): Promise<T> {
  const last = lastCopy<T>(url, config);
  if (last !== undefined) show(last, true);
  const response = await client.get<T>(url, config);
  // Nothing new: leave the page alone.
  if (last === undefined || JSON.stringify(last) !== JSON.stringify(response.data)) show(response.data, false);
  return response.data;
}

const pathOf = (url: string) => url.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/?(api\/)?/, '');

/** The last copy of a read, if there is one that is not too old. */
export function lastCopy<T>(url: string, config: Record<string, unknown> = {}): T | undefined {
  const params = config.params ? JSON.stringify(config.params) : '';
  const wanted = pathOf(url);
  for (const [key, entry] of entries) {
    const [full, keyParams] = key.split('\n');
    if (pathOf(full) !== wanted || keyParams !== params) continue;
    if (Date.now() - entry.at > STALE_MS) return undefined;
    try {
      return JSON.parse(entry.response.data as string) as T;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
