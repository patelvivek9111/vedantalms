import * as website from '@web/utils/authToken';
import { saveToken } from '../session';

export * from '@web/utils/authToken';

/** Same as the website's, and also remembered on the phone. */
export function setMemoryAuthToken(token: string | null) {
  website.setMemoryAuthToken(token);
  saveToken(token);
}
