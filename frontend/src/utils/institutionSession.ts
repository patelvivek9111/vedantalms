/** Session key for Canvas-style school selection on a shared marketing host. */
export const INSTITUTION_CODE_KEY = 'lms:institutionCode';

export function getStoredInstitutionCode(): string | null {
  try {
    const value = sessionStorage.getItem(INSTITUTION_CODE_KEY);
    return value ? String(value).trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

export function setStoredInstitutionCode(code: string | null | undefined) {
  try {
    const normalized = code ? String(code).trim().toUpperCase() : '';
    if (!normalized) {
      sessionStorage.removeItem(INSTITUTION_CODE_KEY);
      return;
    }
    sessionStorage.setItem(INSTITUTION_CODE_KEY, normalized);
  } catch {
    /* ignore */
  }
}

export function clearStoredInstitutionCode() {
  setStoredInstitutionCode(null);
}

/** Prefer ?account= from the URL, then the session pick from Find Your School. */
export function resolveInstitutionCodeFromLocation(
  search: string = typeof window !== 'undefined' ? window.location.search : ''
): string | null {
  try {
    const params = new URLSearchParams(search);
    const fromQuery = (params.get('account') || params.get('institution') || '').trim();
    if (fromQuery) return fromQuery.toUpperCase();
  } catch {
    /* ignore */
  }
  return getStoredInstitutionCode();
}
