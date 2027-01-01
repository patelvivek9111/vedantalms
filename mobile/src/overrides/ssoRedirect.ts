import { API_URL } from '@web/config';
import { getStoredInstitutionCode } from '@web/utils/institutionSession';
import { Native } from '../native';
import { goTo } from '../navigation';

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Opens the school's sign-in page in the phone's secure sheet. Only a hash of `secret` leaves the app, and the
 * code that comes back can't be used without `secret`. The server side is services/app/appSignIn.service.js.
 */
export async function goToSchoolSignIn(address: string): Promise<void> {
  const start = new URL(address);
  if (start.pathname.includes('/sso/saml/')) {
    throw new Error('This kind of sign-in works only on the website for now.');
  }
  const secret = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  start.searchParams.set('appChallenge', base64url(new Uint8Array(hash)));
  start.searchParams.set('account', getStoredInstitutionCode() || '');

  let finish: URL;
  try {
    finish = new URL((await Native.signInWithBrowser({ url: start.href, scheme: 'mysl8te' })).url);
  } catch {
    // The person closed the sheet.
    return;
  }
  const code = finish.searchParams.get('code');
  if (!code) throw new Error(finish.searchParams.get('error') || 'The sign-in did not finish. Please try again.');

  const response = await fetch(`${API_URL}/api/app/sso/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, secret }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.token) throw new Error(result.message || 'The sign-in did not finish. Please try again.');
  // The website's sign-in page finishes from here.
  goTo(`/login?ssoToken=${encodeURIComponent(result.token)}`, { replace: true });
}
