const KEY = 'help:came-from';

/** Remembers the last app page before help was opened, so a request can say where the problem was. */
export function rememberPage(pathname: string) {
  if (pathname.startsWith('/help') || pathname === '/login') return;
  try {
    // The address without its query, which can hold search words or codes.
    sessionStorage.setItem(KEY, pathname);
  } catch {
    /* storage is off */
  }
}

export function pageBeforeHelp(): string {
  try {
    return sessionStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}
