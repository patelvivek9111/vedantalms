/** Puts saved codes, field names and values into words, for any screen that shows them as they were saved. */

const SHORT_FORMS = new Set(['id', 'ids', 'sis', 'lms', 'csv', 'url', 'pdf', 'zip', 'tc', 'rest', 'apaar', 'ferpa', 'gpa']);

/** "legal_hold", "previousSchool", "FINALIZED" or "registrar.hold.placed" as "Legal hold", "Previous school", "Finalized" or "Hold placed". */
export function words(code?: unknown): string {
  const text = String(code ?? '')
    .replace(/^registrar\./, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[._]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(' ')
    .map((w) => (SHORT_FORMS.has(w) ? (w === 'ids' ? 'IDs' : w.toUpperCase()) : w))
    .join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "2 Apr 2026". A chosen date is stored as midnight UTC, so it is shown in UTC and never slips a day. */
export function dayText(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(date.getTime() % 86400000 === 0 ? { timeZone: 'UTC' } : {}) });
}

const isGroup = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** Ids mean nothing to a reader. */
const isInternal = (key: string, v: unknown) => key === '_id' || key === '__v' || (typeof v === 'string' && /^[0-9a-f]{24}$/i.test(v));

export function valueText(v: unknown): string {
  if (v === null || v === undefined || v === '') return '(blank)';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.map(valueText).join(isGroup(v[0]) ? '; ' : ', ') : '(none)';
  if (isGroup(v)) {
    const parts = Object.entries(v).filter(([k, x]) => !isInternal(k, x));
    return parts.length ? parts.map(([k, x]) => `${words(k)}: ${valueText(x)}`).join(', ') : '(none)';
  }
  const text = String(v);
  if (/^\d{4}-\d{2}-\d{2}(T|$)/.test(text)) return dayText(text);
  return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(text) ? words(text) : text;
}

/** A dotted path such as "missingAssignment.mode" as "Missing assignment, mode". */
export const pathText = (path: string) => {
  const [first, ...rest] = path.split('.').map(words);
  return [first, ...rest.map((w) => w.charAt(0).toLowerCase() + w.slice(1))].join(', ');
};

/** Every value in a saved record as a label and its text, with groups opened up. */
export function fieldRows(data: unknown, prefix = ''): { label: string; text: string }[] {
  if (!isGroup(data)) return [];
  return Object.entries(data).flatMap(([k, v]) => {
    if (isInternal(k, v)) return [];
    const path = prefix ? `${prefix}.${k}` : k;
    return isGroup(v) ? fieldRows(v, path) : [{ label: pathText(path), text: valueText(v) }];
  });
}
