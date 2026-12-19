/**
 * Shared chrome for teacher LMS pages (timetable, welfare, parent messages).
 * Matches Dashboard / Inbox / Office: gray surfaces, blue primary.
 */
export const lms = {
  page: 'container mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-8',
  pageWide: 'container mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6 sm:py-8',
  title: 'text-2xl font-semibold tracking-tight text-gray-900 dark:text-gray-50',
  subtitle: 'mt-1.5 max-w-2xl text-sm leading-relaxed text-gray-500 dark:text-gray-400',
  card: 'rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-5',
  cardTitle: 'text-sm font-semibold text-gray-900 dark:text-gray-100',
  cardAction: 'text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400',
  label: 'block text-sm font-medium text-gray-700 dark:text-gray-300',
  input:
    'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm outline-none transition placeholder:text-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100',
  select:
    'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100',
  textarea:
    'mt-1 w-full min-h-[100px] rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100',
  btnPrimary:
    'inline-flex items-center justify-center rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600',
  btnSecondary:
    'inline-flex items-center justify-center rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700',
  btnGhost:
    'inline-flex items-center justify-center rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
  btnDanger:
    'inline-flex items-center justify-center rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50 dark:border-red-900 dark:bg-gray-900 dark:text-red-300',
  alertError:
    'rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200',
  alertOk:
    'rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200',
  list: 'divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white text-sm shadow-sm dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-800',
  listItem: 'px-4 py-3',
  empty: 'px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400',
  muted: 'text-sm text-gray-500 dark:text-gray-400',
  pill: 'inline-flex items-center rounded-md bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200',
  pillOk:
    'inline-flex items-center rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  pillWarn:
    'inline-flex items-center rounded-md bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  pillOff:
    'inline-flex items-center rounded-md bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-500 dark:bg-gray-700 dark:text-gray-400',
  tabRow: 'flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800',
  tab: 'rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-white/70 dark:text-gray-300 dark:hover:bg-gray-700',
  tabActive: 'rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm',
  sectionTitle: 'mb-3 text-sm font-semibold text-gray-800 dark:text-gray-100',
  cardMuted:
    'rounded-xl border border-gray-200 bg-gray-50/90 p-4 dark:border-gray-700 dark:bg-gray-900/50 sm:p-5',
  /** Compatibility aliases so Welfare can swap Office `ru` ↔ LMS chrome. */
  shell: '',
  container: 'container mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-8',
} as const;

export type LmsPageUi = typeof lms;
