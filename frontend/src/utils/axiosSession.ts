import axios, { type InternalAxiosRequestConfig } from 'axios';
import { API_URL } from '../config';
import { installRequestCache } from '../lib/requestCache';

function isOwnApi(url: string): boolean {
  if (API_URL) return url.startsWith(`${API_URL}/`);
  return url.startsWith('/') && !url.startsWith('//');
}

/**
 * A tab can be signed in by the cookie alone, with no token in its own storage. Calls to our API
 * then need to send the cookie, and must not send "Bearer null" in its place.
 */
export function attachSession(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  if (!isOwnApi(config.url || '')) return config;
  config.withCredentials = true;
  if (/^Bearer (null|undefined)$/.test(String(config.headers.get('Authorization') ?? ''))) {
    config.headers.delete('Authorization');
  }
  return config;
}

axios.interceptors.request.use(attachSession);
installRequestCache(axios, axios.getAdapter);
