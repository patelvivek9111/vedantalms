/** Moves the website's router to another page, from code that is outside its screens. */
export function goTo(path: string, { replace = false } = {}): void {
  if (!path.startsWith('/') || path.startsWith('//')) return;
  if (replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
}
