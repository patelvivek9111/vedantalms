/** The list a request was opened from, so its page can go back to it and step through it. */
type Trail = { search: string; ids: string[] };
const KEY = 'help-desk-list';

export function rememberList(trail: Trail) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    /* Private windows may refuse storage; the page then shows a plain link back. */
  }
}

export function deskTrail(): Trail {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || '') as Trail;
    if (typeof saved.search === 'string' && Array.isArray(saved.ids)) return saved;
  } catch {
    /* nothing saved */
  }
  return { search: '', ids: [] };
}
