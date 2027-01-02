import { Native } from './native';

const TOKEN_KEY = 'lms_auth_token';
const SCHOOL_KEY = 'lms:institutionCode';
const SAVED_SCHOOL_KEY = 'mysl8te:school';

/**
 * The website keeps a sign-in for as long as its tab is open. An app is expected to remember it, so
 * the same two values are also kept on the phone and put back before the website's code starts.
 */
export async function restoreSession(): Promise<void> {
  try {
    const { value } = await Native.getToken();
    if (value && !sessionStorage.getItem(TOKEN_KEY)) sessionStorage.setItem(TOKEN_KEY, value);
  } catch (error) {
    console.error('[app] could not read the saved sign-in', error);
  }
  const school = localStorage.getItem(SAVED_SCHOOL_KEY);
  if (school && !sessionStorage.getItem(SCHOOL_KEY)) sessionStorage.setItem(SCHOOL_KEY, school);
}

/** Writes happen in order, so signing out can't be undone by a slower save before it. */
let writing: Promise<unknown> = Promise.resolve();

export function saveToken(value: string | null): void {
  writing = writing
    .then(() => Native.setToken({ value }))
    .catch((error) => console.error('[app] could not save the sign-in', error));
}

export function saveSchool(code: string | null): void {
  if (code) localStorage.setItem(SAVED_SCHOOL_KEY, code);
  else localStorage.removeItem(SAVED_SCHOOL_KEY);
}
