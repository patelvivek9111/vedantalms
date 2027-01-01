import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import api from '@web/services/api';
import { Native } from './native';
import { goTo } from './navigation';

/** The address Apple gave this phone, once it has one. */
let phone: string | null = null;
let signedIn = false;
let listening: Promise<unknown> | null = null;

async function tellServer(): Promise<void> {
  if (!phone || !signedIn) return;
  const { sandbox } = await Native.getBuild();
  await api.post('/app/devices', { token: phone, platform: 'ios', sandbox });
}

export function listenForPush(): Promise<unknown> {
  listening ??= Promise.all([
    PushNotifications.addListener('registration', ({ value }) => {
      phone = value;
      tellServer().catch((error) => console.error('[app] could not register this phone', error));
    }),
    PushNotifications.addListener('registrationError', (error) => console.error('[app] no push address', error)),
    PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const link = notification.data?.link;
      if (typeof link === 'string') goTo(link);
    }),
  ]);
  return listening;
}

/** Asks once. Someone who said no can change it in the phone's own settings. */
export async function startPush(): Promise<void> {
  signedIn = true;
  // The question would cover the pictures a test build takes.
  if (!Capacitor.isNativePlatform() || import.meta.env.VITE_APP_TOUR) return;
  let { receive } = await PushNotifications.checkPermissions();
  if (receive.startsWith('prompt')) receive = (await PushNotifications.requestPermissions()).receive;
  if (receive !== 'granted') return;
  if (phone) await tellServer();
  else await PushNotifications.register();
}

/** Before signing out, while the server still knows who is asking. */
export async function stopPush(): Promise<void> {
  signedIn = false;
  if (!Capacitor.isNativePlatform()) return;
  const token = phone;
  phone = null;
  // Stops them on this phone even if the server can't be reached.
  await PushNotifications.unregister();
  await PushNotifications.removeAllDeliveredNotifications();
  await Native.clearBadge();
  if (token) await api.post('/app/devices/remove', { token }, { timeout: 4000 });
}

export async function clearPushBadge(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await Native.clearBadge();
  await PushNotifications.removeAllDeliveredNotifications();
}

export async function pushIsAllowed(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  return (await PushNotifications.checkPermissions()).receive === 'granted';
}
