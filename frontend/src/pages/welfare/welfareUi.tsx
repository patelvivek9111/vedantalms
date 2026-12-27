import React from 'react';
import { ru } from '../registrar/registrarUi';
import { ms } from '../../styles/ms';

/** The Office keeps its own look; teachers get the MySl8te theme. Same markup, two sets of classes. */
const officeUi = {
  ...ru,
  tabRow: 'flex flex-wrap gap-1',
  name: 'text-[17px] font-semibold text-ms-ink',
  text: 'text-[16px] text-ms-ink',
  meta: 'text-[15px] text-ms-muted',
  danger: 'font-semibold text-red-700',
  check: 'flex items-center gap-2 text-[16px] text-ms-ink',
  divide: 'divide-y divide-ms-line',
  sheet: ru.list,
  row: 'px-4 py-4',
  rowHover: 'transition-colors hover:bg-ms-sunk',
  filter: ru.tab,
  filterActive: ru.tabActive,
  popover: 'rounded-md border border-ms-line bg-ms-page shadow-lg',
  popoverLine: 'border-b border-ms-line',
  option: 'px-3 py-2.5 text-[16px] text-ms-ink hover:bg-ms-sunk',
  tableHead: 'text-left text-[15px] text-ms-muted [&>th]:py-2 [&>th]:font-medium',
  tableRow: 'border-t border-ms-line text-[16px] text-ms-ink [&>td]:py-2',
};

export type WelfareTokens = { [K in keyof typeof officeUi]: string };

const teacherUi: WelfareTokens = {
  ...officeUi,
  title: 'ms-display hidden text-[44px] lg:block',
  subtitle: 'text-[17px] text-ms-muted lg:mt-3',
  // No overflow clipping here: the student list opens past the edge.
  card: 'rounded-lg border border-ms-line bg-ms-page p-5 sm:p-6',
  cardMuted: 'rounded-md bg-ms-sunk p-4 sm:p-5',
  cardAction: 'text-[16px] font-medium text-ms-accent underline-offset-4 hover:underline',
  sectionTitle: 'mb-2 text-[18px] font-semibold text-ms-ink',
  label: `block ${ms.label}`,
  input: ms.input,
  select: ms.input,
  textarea: `${ms.input} resize-y`,
  btnPrimary: ms.btnPrimary,
  btnSecondary: ms.btnSecondary,
  btnGhost: ms.btnSecondary,
  alertError:
    'rounded-md border border-red-300 bg-red-50 px-4 py-3 text-[16px] text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200',
  alertOk:
    'rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-[16px] text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200',
  pill: 'inline-flex items-center gap-2 rounded-md bg-ms-sunk px-2.5 py-1.5 text-[15px] text-ms-ink',
  muted: ms.small,
  tabRow: 'flex gap-6 overflow-x-auto border-b border-ms-line [scrollbar-width:none]',
  tab: 'shrink-0 border-b-2 border-transparent !px-0 py-3 text-[17px] font-medium leading-snug text-ms-muted transition-colors hover:text-ms-ink focus-visible:![outline-offset:-2px]',
  tabActive:
    'shrink-0 border-b-2 border-ms-accent !px-0 py-3 text-[17px] font-semibold leading-snug text-ms-ink focus-visible:![outline-offset:-2px]',
  name: 'text-[17px] font-semibold leading-snug text-ms-ink',
  text: 'text-[16px] leading-normal text-ms-ink',
  meta: 'text-[15px] leading-normal text-ms-muted',
  danger: 'font-semibold text-red-700 dark:text-red-300',
  check: 'flex items-center gap-2.5 text-[16px] text-ms-ink',
  divide: 'divide-y divide-ms-line',
  sheet: ms.sheet,
  row: 'px-5 py-5',
  rowHover: 'transition-colors hover:bg-ms-sunk',
  filter:
    'shrink-0 rounded-md px-3 py-2.5 text-[16px] font-medium leading-none text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink',
  filterActive: 'shrink-0 rounded-md bg-ms-accent px-3 py-2.5 text-[16px] font-medium leading-none text-ms-on-accent',
  popover: 'rounded-md border border-ms-line bg-ms-page shadow-lg',
  popoverLine: 'border-b border-ms-line',
  option: 'px-3.5 py-2.5 text-[16px] text-ms-ink hover:bg-ms-sunk',
  tableHead: 'text-left text-[15px] text-ms-muted [&>th]:py-2.5 [&>th]:pr-4 [&>th]:font-medium',
  tableRow: 'border-t border-ms-line text-[16px] text-ms-ink [&>td]:py-3 [&>td]:pr-4',
};

export const welfareUi = { office: officeUi as WelfareTokens, teacher: teacherUi };

const WelfareUiContext = React.createContext<WelfareTokens>(officeUi);
export const WelfareUiProvider = WelfareUiContext.Provider;
export const useUi = () => React.useContext(WelfareUiContext);

const MARK = {
  good: 'bg-emerald-600 dark:bg-emerald-400',
  low: 'border-2 border-amber-600 dark:border-amber-400',
  medium: 'bg-amber-600 dark:bg-amber-400',
  high: 'bg-red-600 dark:bg-red-400',
};

/** A small coloured square next to the words, so colour is never the only signal. */
export function Mark({ tone }: { tone: keyof typeof MARK }) {
  return <span aria-hidden className={`inline-block h-2.5 w-2.5 shrink-0 rounded-[3px] ${MARK[tone]}`} />;
}
