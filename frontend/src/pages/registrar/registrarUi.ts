/**
 * Shared Office UI tokens — same gray surfaces + blue primary as the teacher LMS
 * (Dashboard / Inbox), so Office and LMS feel like one product.
 */
export const ru = {
  page: 'space-y-5',
  shell: 'registrar-office relative min-h-[calc(100dvh-4rem)] bg-gray-50 dark:bg-gray-950',
  container: 'relative mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6 sm:py-8',
  officeContainer: 'relative mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6 sm:py-6',
  sideLink:
    'block rounded-lg px-3 py-2 text-sm text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-gray-50',
  sideLinkActive:
    'block rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white shadow-sm dark:bg-blue-500',
  sideGroup:
    'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium text-gray-700 transition hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800',
  sideGroupActive:
    'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-semibold text-gray-900 transition hover:bg-gray-100 dark:text-gray-50 dark:hover:bg-gray-800',
  headerRow: 'flex flex-wrap items-start justify-between gap-4',
  title: 'text-2xl font-semibold tracking-tight text-gray-900 dark:text-gray-50 sm:text-[1.65rem]',
  subtitle: 'mt-1.5 max-w-2xl text-sm leading-relaxed text-gray-500 dark:text-gray-400',
  backLink:
    'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-sm transition hover:border-gray-300 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700',
  nav:
    'flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 shadow-sm dark:border-gray-700 dark:bg-gray-800 scrollbar-thin',
  navLink:
    'shrink-0 rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-gray-50',
  navLinkActive:
    'shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white shadow-sm dark:bg-blue-500',
  card:
    'rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-5',
  cardMuted:
    'rounded-2xl border border-gray-200 bg-gray-50/90 p-4 dark:border-gray-700 dark:bg-gray-900/50 sm:p-5',
  cardHead: 'mb-3 flex flex-wrap items-center justify-between gap-2',
  cardTitle: 'text-sm font-semibold text-gray-900 dark:text-gray-100',
  cardAction:
    'text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400',
  kpi:
    'group relative overflow-hidden rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md dark:border-gray-700 dark:bg-gray-800 dark:hover:border-gray-600',
  kpiLabel: 'text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500 dark:text-gray-400',
  kpiValue: 'mt-2 text-3xl font-semibold tracking-tight text-gray-900 dark:text-gray-50',
  kpiAccent: 'absolute inset-y-0 left-0 w-1 bg-blue-600 opacity-80 transition group-hover:opacity-100',
  sectionTitle: 'mb-3 text-sm font-semibold text-gray-800 dark:text-gray-100',
  label: 'block text-sm font-medium text-gray-700 dark:text-gray-300',
  input:
    'mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm outline-none transition placeholder:text-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-blue-400',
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
  alertInfo:
    'rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-sm text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200',
  list:
    'divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white text-sm shadow-sm dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-800',
  listItem: 'px-4 py-3',
  pill: 'inline-flex items-center rounded-md bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200',
  pillOk:
    'inline-flex items-center rounded-md bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  pillWarn:
    'inline-flex items-center rounded-md bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  pillOff:
    'inline-flex items-center rounded-md bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-500 dark:bg-gray-700 dark:text-gray-400',
  muted: 'text-sm text-gray-500 dark:text-gray-400',
  link: 'font-medium text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400',
  tabRow: 'flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800',
  tab: 'rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-white/70 dark:text-gray-300 dark:hover:bg-gray-700',
  tabActive: 'rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm',
  empty: 'px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400',
} as const;

export type RegistrarUi = typeof ru;
