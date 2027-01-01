import type { PublicInstitution } from '@web/services/institutionDirectory';

export * from '@web/services/institutionDirectory';

/** A school with its own web address still signs in inside the app. */
export function schoolLoginHref(institution: PublicInstitution): string {
  return `/login?account=${encodeURIComponent(institution.code)}`;
}

/** The web address is of no use here, so the list shows only the school's name and code. */
export function visibleSchoolHost(): string | null {
  return null;
}
