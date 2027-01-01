import * as website from '@web/utils/institutionSession';
import { saveSchool } from '../session';

export * from '@web/utils/institutionSession';

/** Same as the website's, and also remembered on the phone. */
export function setStoredInstitutionCode(code: string | null | undefined) {
  website.setStoredInstitutionCode(code);
  saveSchool(website.getStoredInstitutionCode());
}

export function clearStoredInstitutionCode() {
  setStoredInstitutionCode(null);
}
