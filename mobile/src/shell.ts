import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import axios from 'axios';
import api from '@web/services/api';
import { API_URL } from '@web/config';
import { queryClient } from '@web/lib/queryClient';
import { inboxQueryKeys } from '@web/hooks/inbox/inboxQueryKeys';
import { fetchConversations } from '@web/services/inboxService';
import { getMemoryAuthToken, setMemoryAuthToken } from '@web/utils/authToken';
import { Native } from './native';
import { showNotice } from './notice';
import { clearPushBadge, listenForPush, startPush, stopPush } from './push';

const DAY = 24 * 60 * 60;

const quietly = (work: Promise<unknown>) => void work.catch((error) => console.warn('[app]', error));

/** The phone's status bar and its own screens follow the light or dark look chosen in the app. */
function followTheme(): void {
  const root = document.documentElement;
  const tell = () => quietly(Native.setTheme({ dark: root.classList.contains('dark') }));
  new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ['class'] });
}

function tokenAge(token: string): number {
  try {
    const { iat } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return Date.now() / 1000 - iat;
  } catch {
    return 0;
  }
}

/** The sign-in lasts a month from the last time the app was used. Renewed once a day at most. */
async function staySignedIn(): Promise<void> {
  const before = getMemoryAuthToken();
  if (!before || tokenAge(before) < DAY) return;
  const { data } = await api.post('/app/session');
  // Signing out or Student View may have happened while this was on its way.
  if (data?.token && getMemoryAuthToken() === before) setMemoryAuthToken(data.token);
}

/** A browser sign-in may last only half an hour. Ask for the app's own, or keep this one if the server can't. */
async function longerSignIn(token: string): Promise<string> {
  try {
    const { data } = await axios.post(`${API_URL}/api/app/session`, null, { headers: { Authorization: `Bearer ${token}` } });
    return data?.token || token;
  } catch {
    return token;
  }
}

/** Fetches the messages before anyone taps Inbox, and keeps them while the app is open, so the list shows at once. */
function readyInbox(userId: string): void {
  const queryKey = inboxQueryKeys.conversations(userId);
  queryClient.setQueryDefaults(queryKey, { gcTime: Infinity });
  void queryClient.prefetchQuery({ queryKey, queryFn: () => fetchConversations(), staleTime: 10_000 });
}

function watchSignIn(): void {
  api.interceptors.request.use(async (config) => {
    if (/^\/?auth\/logout$/.test(config.url || '')) await stopPush().catch(() => undefined);
    return config;
  });
  api.interceptors.response.use(
    async (response) => {
      if (/^\/?auth\/login$/.test(response.config.url || '') && response.data?.token) {
        response.data.token = await longerSignIn(response.data.token);
      }
      const person = response.data?.user;
      const inboxOf = /^\/?auth\/(me|login)$/.test(response.config.url || '') && person?.role !== 'parent' && String(person?.id || person?._id || '');
      // After the screen has its sign-in, and without holding up the first page.
      if (inboxOf) setTimeout(() => getMemoryAuthToken() && readyInbox(inboxOf), 1500);
      const signedIn = /^\/?auth\/(me|login)$/.test(response.config.url || '') && response.data?.user;
      if (signedIn && !response.data.user.isTestStudent) {
        quietly(startPush());
        quietly(staySignedIn());
      }
      return response;
    },
    (error) => {
      // Without this, opening the app with no connection would look like being signed out.
      const opening = /^\/?auth\/me$/.test(error.config?.url || '') && getMemoryAuthToken();
      if (opening && !error.response && axios.isAxiosError(error)) {
        showNotice({
          title: "You're offline",
          text: 'MySl8te needs a connection to open. Check your Wi-Fi or mobile data, then try again.',
          button: 'Try again',
          onPress: () => window.location.reload(),
        });
      }
      return Promise.reject(error);
    }
  );
}

const isOlder = (mine: string, minimum: string) => {
  const [a, b] = [mine, minimum].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i += 1) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  return false;
};

/** Only used when a server change would break old copies of the app. */
async function checkVersion(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const { version } = await App.getInfo();
  const { data } = await axios.get(`${API_URL}/api/app/version`);
  if (!isOlder(version, String(data?.minimum || '0'))) return;
  const store = String(data.storeUrl || '');
  showNotice({
    title: 'Update MySl8te',
    text: 'This version no longer works with your school. Get the new one from the App Store.',
    ...(store ? { button: 'Open the App Store', onPress: () => window.open(store, '_blank') } : {}),
  });
}

function afterFirstPaint(work: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(work));
}

export async function startShell(): Promise<void> {
  followTheme();
  watchSignIn();
  await listenForPush().catch(() => undefined);
  quietly(checkVersion());
  quietly(
    App.addListener('resume', () => {
      quietly(staySignedIn());
      quietly(clearPushBadge());
    })
  );
}

/** Takes the launch picture away once there is a screen behind it. */
export function showApp(): void {
  afterFirstPaint(() => {
    quietly(SplashScreen.hide({ fadeOutDuration: 200 }));
    quietly(clearPushBadge());
  });
}
