/**
 * Shared Office UI tokens. Pages that use these classes need `.ms-theme`
 * on an ancestor so the colour tokens resolve.
 */
export const ru = {
  page: 'space-y-6',
  shell: 'registrar-office ms-theme ms-app ms-app-page relative min-h-[calc(100dvh-4rem)] bg-ms-page text-ms-ink',
  container: 'relative mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8',
  officeContainer: 'relative mx-auto max-w-[1440px] space-y-6 px-4 py-5 sm:px-6 sm:py-6 lg:px-10',
  sideLink:
    'block rounded-md px-3 py-2.5 text-[16px] text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink',
  sideLinkActive:
    'block rounded-md bg-ms-sunk px-3 py-2.5 text-[16px] font-semibold text-ms-ink',
  sideGroup:
    'flex w-full items-center justify-between rounded-md px-3 py-2.5 text-left text-[16px] font-medium text-ms-ink transition-colors hover:bg-ms-sunk',
  sideGroupActive:
    'flex w-full items-center justify-between rounded-md bg-ms-sunk px-3 py-2.5 text-left text-[16px] font-semibold text-ms-ink',
  headerRow: 'flex flex-wrap items-start justify-between gap-4',
  title: 'text-[28px] font-semibold leading-tight text-ms-ink',
  subtitle: 'mt-1.5 max-w-2xl text-[16px] leading-relaxed text-ms-muted',
  backLink:
    'inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-ms-line px-3 py-2 text-[15px] font-medium text-ms-ink hover:bg-ms-sunk',
  nav: 'flex gap-1 overflow-x-auto border-b border-ms-line',
  navLink:
    'shrink-0 border-b-2 border-transparent px-3 py-2.5 text-[16px] font-medium text-ms-muted hover:text-ms-ink',
  navLinkActive:
    'shrink-0 border-b-2 border-ms-accent px-3 py-2.5 text-[16px] font-semibold text-ms-ink',
  card: 'rounded-lg border border-ms-line bg-ms-page p-4 text-ms-ink sm:p-5',
  cardMuted: 'rounded-lg bg-ms-sunk p-4 text-ms-ink sm:p-5',
  cardHead: 'mb-3 flex flex-wrap items-center justify-between gap-2',
  cardTitle: 'text-[17px] font-semibold text-ms-ink',
  cardAction: 'text-[16px] font-medium text-ms-accent underline-offset-4 hover:underline',
  kpi: 'min-w-0 rounded-lg border border-ms-line bg-ms-page px-4 py-4',
  kpiLabel: 'text-[15px] text-ms-muted',
  kpiValue: 'mt-1 text-[28px] font-semibold tabular-nums leading-none text-ms-ink',
  kpiAccent: 'hidden',
  sectionTitle: 'mb-3 text-[17px] font-semibold text-ms-ink',
  label: 'block text-[15px] font-medium text-ms-ink [&>input:not([type=checkbox]):not([type=radio])]:block [&>select]:block',
  /** Inline control for toolbars and table rows. Same height as the buttons beside it. */
  field:
    'min-h-[44px] min-w-0 rounded-md border border-ms-line bg-ms-page px-3 py-2 text-[16px] leading-normal text-ms-ink outline-none transition-colors placeholder:text-ms-muted/80 focus:border-ms-accent focus:ring-1 focus:ring-ms-accent focus-visible:!outline-none disabled:cursor-not-allowed disabled:opacity-60',
  input:
    'mt-1.5 w-full rounded-md border border-ms-line bg-ms-page px-3.5 py-2.5 text-[16px] text-ms-ink outline-none transition-colors placeholder:text-ms-muted/80 focus:border-ms-accent focus:ring-1 focus:ring-ms-accent focus-visible:!outline-none',
  select:
    'mt-1.5 w-full rounded-md border border-ms-line bg-ms-page px-3.5 py-2.5 text-[16px] text-ms-ink outline-none transition-colors focus:border-ms-accent focus:ring-1 focus:ring-ms-accent focus-visible:!outline-none',
  textarea:
    'mt-1.5 min-h-[100px] w-full rounded-md border border-ms-line bg-ms-page px-3.5 py-2.5 text-[16px] text-ms-ink outline-none transition-colors focus:border-ms-accent focus:ring-1 focus:ring-ms-accent focus-visible:!outline-none',
  btnPrimary:
    'inline-flex min-h-[44px] items-center justify-center rounded-md bg-ms-accent px-4 py-2.5 text-[16px] font-semibold text-ms-on-accent hover:bg-ms-accent-hover disabled:cursor-not-allowed disabled:opacity-60',
  btnSecondary:
    'inline-flex min-h-[44px] items-center justify-center rounded-md border border-ms-line px-4 py-2.5 text-[16px] font-medium text-ms-ink hover:bg-ms-sunk disabled:opacity-50',
  btnGhost:
    'inline-flex min-h-[40px] items-center justify-center rounded-md px-3 py-2 text-[16px] font-medium text-ms-ink hover:bg-ms-sunk',
  btnDanger:
    'inline-flex min-h-[44px] items-center justify-center rounded-md border border-red-200 px-4 py-2.5 text-[16px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50',
  alertError: 'rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[16px] text-red-800',
  alertOk: 'rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[16px] text-emerald-900',
  alertWarn: 'rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[16px] text-amber-900',
  alertInfo: 'rounded-lg border border-ms-line bg-ms-sunk px-4 py-3 text-[16px] text-ms-ink',
  list: 'divide-y divide-ms-line overflow-hidden rounded-lg border border-ms-line bg-ms-page text-[16px] text-ms-ink',
  listItem: 'px-4 py-3',
  pill: 'inline-flex items-center rounded-md bg-ms-sunk px-2.5 py-1 text-[15px] font-medium text-ms-ink',
  pillOk: 'inline-flex items-center rounded-md bg-emerald-50 px-2.5 py-1 text-[15px] font-medium text-emerald-900',
  pillWarn: 'inline-flex items-center rounded-md bg-amber-50 px-2.5 py-1 text-[15px] font-medium text-amber-900',
  pillOff: 'inline-flex items-center rounded-md bg-ms-sunk px-2.5 py-1 text-[15px] font-medium text-ms-muted',
  muted: 'text-[16px] text-ms-muted',
  link: 'font-medium text-ms-accent underline-offset-4 hover:underline',
  tabRow: 'flex flex-wrap gap-1 border-b border-ms-line',
  tab: 'border-b-2 border-transparent px-3 py-2 text-[16px] font-medium text-ms-muted hover:text-ms-ink',
  tabActive: 'border-b-2 border-ms-accent px-3 py-2 text-[16px] font-semibold text-ms-ink',
  empty: 'px-4 py-8 text-center text-[16px] text-ms-muted',
} as const;

export type RegistrarUi = typeof ru;
