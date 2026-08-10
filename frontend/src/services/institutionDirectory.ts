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

/**
 * Navigate to a school's login — cross-host when they have a dedicated domain,
 * otherwise same-origin /login?account=CODE (local / shared marketing host).
 */
export function schoolLoginHref(institution: PublicInstitution): string {
  if (institution.crossHostLoginUrl) return institution.crossHostLoginUrl;
  if (institution.loginPath) return institution.loginPath;
  if (institution.primaryHost) {
    const host = String(institution.primaryHost).toLowerCase();
    const here = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
    if (host && here && host !== here) {
      const isLocal = host === 'localhost' || host.endsWith('.localhost');
      const scheme = isLocal ? 'http' : 'https';
      return `${scheme}://${host}/login?account=${encodeURIComponent(institution.code)}`;
    }
  }
  return `/login?account=${encodeURIComponent(institution.code)}`;
}
