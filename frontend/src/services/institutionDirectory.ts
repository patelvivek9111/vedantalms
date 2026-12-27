import api from '../services/api';

export type PublicInstitution = {
  name: string;
  code: string;
  institutionMode?: string;
  primaryHost?: string | null;
  brand?: {
    displayName?: string;
    wordmark?: string;
    logoUrl?: string;
    primaryColor?: string;
  };
  loginPath?: string;
  crossHostLoginUrl?: string | null;
  isMarketingPortal?: boolean;
};

export async function searchInstitutions(q: string): Promise<PublicInstitution[]> {
  const res = await api.get('/institutions/search', { params: { q } });
  return Array.isArray(res.data?.data) ? res.data.data : [];
}

export async function getInstitutionByCode(code: string): Promise<PublicInstitution | null> {
  try {
    const res = await api.get(`/institutions/${encodeURIComponent(code)}`);
    return res.data?.data || null;
  } catch {
    return null;
  }
}

function hostnameOf(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/^www\./, '');
}

/** Loopback names only work on the machine running the app, never on a phone. */
export function isLoopbackHost(host: string): boolean {
  const normalized = hostnameOf(host);
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized.endsWith('.localhost')
  );
}

/** Host label for Find your school. Hide a leftover localhost value on the public site. */
export function visibleSchoolHost(host?: string | null): string | null {
  if (!host) return null;
  const here = typeof window !== 'undefined' ? window.location.hostname : '';
  if (isLoopbackHost(host) && here && !isLoopbackHost(here)) return null;
  return host;
}

function usableCrossHostUrl(url: string): boolean {
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://mysl8te.com');
    const here = typeof window !== 'undefined' ? window.location.hostname : '';
    if (isLoopbackHost(parsed.hostname) && here && !isLoopbackHost(here)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Navigate to a school's login — cross-host when they have a dedicated domain,
 * otherwise same-origin /login?account=CODE (local / shared marketing host).
 */
export function schoolLoginHref(institution: PublicInstitution): string {
  if (institution.crossHostLoginUrl && usableCrossHostUrl(institution.crossHostLoginUrl)) {
    return institution.crossHostLoginUrl;
  }
  if (institution.loginPath && !/^https?:\/\//i.test(institution.loginPath)) return institution.loginPath;
  if (institution.loginPath && usableCrossHostUrl(institution.loginPath)) return institution.loginPath;
  if (institution.primaryHost) {
    const host = hostnameOf(institution.primaryHost);
    const here = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
    if (host && here && host !== here && !(isLoopbackHost(host) && !isLoopbackHost(here))) {
      const isLocal = host === 'localhost' || host.endsWith('.localhost');
      const scheme = isLocal ? 'http' : 'https';
      return `${scheme}://${host}/login?account=${encodeURIComponent(institution.code)}`;
    }
  }
  return `/login?account=${encodeURIComponent(institution.code)}`;
}
