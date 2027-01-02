import type { NativeBridge } from './native';

const KEY = 'mysl8te:dev-token';

/** Browser stand-in for development only. The installed app always uses the iPhone side. */
export const nativeWeb: NativeBridge = {
  getBuild: async () => ({ sandbox: true }),
  getToken: async () => ({ value: localStorage.getItem(KEY) }),
  setToken: async ({ value }) => (value ? localStorage.setItem(KEY, value) : localStorage.removeItem(KEY)),
  openFile: async ({ name, data }) => {
    console.info('[app] open file', name, data.length);
    window.dispatchEvent(new CustomEvent('dev:open-file', { detail: { name, size: data.length } }));
  },
  print: async () => console.info('[app] print'),
  setTheme: async () => undefined,
  signInWithBrowser: async () => {
    throw new Error('Not available in a browser');
  },
  clearBadge: async () => undefined,
};
