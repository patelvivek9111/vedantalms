import { registerPlugin } from '@capacitor/core';

/** What the app asks the phone for. The iPhone side is ios/App/App/NativePlugin.swift. */
export interface NativeBridge {
  /** `sandbox` is true for builds installed from Xcode, which use Apple's test push service. */
  getBuild(): Promise<{ sandbox: boolean }>;
  /** Kept in the iPhone's Keychain, on this phone only. */
  getToken(): Promise<{ value: string | null }>;
  setToken(options: { value: string | null }): Promise<void>;
  /** Shows a file in the phone's own viewer, which has Share, Save to Files and Print. */
  openFile(options: { name: string; data: string }): Promise<void>;
  /** Opens the phone's print sheet for the page on screen. */
  print(): Promise<void>;
  setTheme(options: { dark: boolean }): Promise<void>;
  /** Opens a school's own sign-in page in a secure sheet and gives back the address it ends on. */
  signInWithBrowser(options: { url: string; scheme: string }): Promise<{ url: string }>;
  clearBadge(): Promise<void>;
}

export const Native = registerPlugin<NativeBridge>('MySl8teNative', {
  // Used by `npm run dev` in a normal browser, to check the screens without an iPhone.
  web: () => import('./nativeWeb').then((m) => m.nativeWeb),
});
