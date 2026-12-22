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
    'mt-1.5 w-full rounded-md border border-ms-line bg-ms-page px-3.5 py-2.5 text-[16px] text-ms-ink outline-none transition-colors placeholder:text-ms-muted/80 focus:border-ms-accent focus:ring-1 focus:ring-ms-accent',
} as const;
