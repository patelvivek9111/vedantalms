/**
 * Class strings for pages using the MySl8te theme (`.ms-theme`, see msTheme.css).
 * Usage guide: docs/design-style.md
 */
const button =
  'inline-flex items-center justify-center rounded-md px-5 py-3 text-[16px] font-semibold leading-none transition-colors';

export const ms = {
  container: 'mx-auto w-full max-w-[1240px] px-5 sm:px-8',
  section: 'py-20 sm:py-28',

  h1: 'ms-display text-[clamp(2.9rem,6.2vw,5.6rem)]',
  h2: 'ms-display text-[clamp(2.4rem,4.4vw,3.9rem)]',
  h3: 'text-[21px] font-semibold leading-snug text-ms-ink',
  lead: 'text-[19px] leading-[1.5] text-ms-muted',
  body: 'text-[17px] leading-[1.55] text-ms-muted',
  small: 'text-[15px] leading-normal text-ms-muted',

  /** Default action on a light surface. */
  btnPrimary: `${button} bg-ms-accent text-ms-on-accent hover:bg-ms-accent-hover disabled:cursor-not-allowed disabled:opacity-60`,
  btnSecondary: `${button} border border-ms-line text-ms-ink hover:bg-ms-sunk`,
  /** The one main action on a dark field. */
  btnGilt: `${button} bg-ms-gilt text-ms-field-deep hover:bg-ms-gilt-hover`,
  btnOnField: `${button} border border-ms-field-line text-ms-on-field hover:bg-ms-field-line/60`,

  label: 'text-[15px] font-medium text-ms-ink',
  input:
    'mt-1.5 w-full rounded-md border border-ms-line bg-ms-page px-3.5 py-2.5 text-[16px] text-ms-ink outline-none transition-colors placeholder:text-ms-muted/80 focus:border-ms-accent focus:ring-1 focus:ring-ms-accent focus-visible:!outline-none',
  /** Add to `input` when its value is invalid. */
  inputError: '!border-red-600 focus:!ring-red-600 dark:!border-red-400 dark:focus:!ring-red-400',
  /** Message directly under an invalid input. */
  fieldError: 'mt-1.5 text-[15px] font-medium text-red-700 dark:text-red-300',
  /** Error for the whole form, placed just above its main button. */
  alertError:
    'rounded-md border border-red-300 bg-red-50 px-4 py-3 text-[16px] font-medium text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200',
  /** The explicit padding also opts out of the wide phone padding index.css gives plain links. */
  link: 'rounded-sm px-0 py-2 text-[15px] font-semibold text-ms-accent underline-offset-4 hover:underline',

  /** Search box with room for a leading icon; the page's main control, so taller than `input`. */
  searchInput:
    'h-14 w-full rounded-md border border-ms-line bg-ms-page pl-12 pr-4 text-[18px] text-ms-ink outline-none transition-colors placeholder:text-ms-muted/80 focus:border-ms-accent focus:ring-1 focus:ring-ms-accent focus-visible:!outline-none',

  /** Outlined working surface on `bg-ms-page`. Split it with `border-ms-line` rules, not nested cards. */
  sheet: 'overflow-hidden rounded-lg border border-ms-line bg-ms-page text-ms-ink',
  /** Full-width clickable row inside a sheet. The ring is inset because the sheet clips its edges. */
  listRow:
    'flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-ms-sunk focus-visible:-outline-offset-2 sm:px-7',
} as const;
