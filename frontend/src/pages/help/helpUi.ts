import { ms } from '../../styles/ms';

/** A row of tabs that slides sideways on phones, with no scrollbar drawn over it. */
const sideScroll = 'overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

/** Classes shared by the help pages, on top of `ms`. */
export const helpUi = {
  /** `px-0` keeps index.css from padding links inside sentences on phones. */
  link: 'px-0 font-medium text-ms-accent underline decoration-ms-line underline-offset-4 transition-colors hover:decoration-ms-accent',
  error: 'text-[16px] font-medium text-red-700 dark:text-red-300',
  h1: 'ms-display text-[clamp(2.25rem,4.4vw,3.25rem)] text-ms-ink',
  h2: 'text-[21px] font-semibold leading-snug text-ms-ink',
  h3: 'text-[17px] font-semibold leading-snug text-ms-ink',
  text: 'text-[17px] leading-[1.6] text-ms-ink',
  field: `${ms.input} min-h-[46px]`,
  fieldset: 'border-t border-ms-line px-5 py-6 first:border-t-0 sm:px-7',
  btn: ms.btnPrimary,
  btnQuiet: ms.btnSecondary,
  tabs: `flex gap-x-5 border-b border-ms-line sm:gap-x-6 ${sideScroll}`,
  sideScroll,
  tab: (on: boolean) =>
    `flex min-h-11 shrink-0 items-center gap-2 border-b-2 text-[16px] transition-colors focus-visible:-outline-offset-2 ${
      on ? 'border-ms-accent font-semibold text-ms-ink' : 'border-transparent text-ms-muted hover:text-ms-ink'
    }`,
} as const;
