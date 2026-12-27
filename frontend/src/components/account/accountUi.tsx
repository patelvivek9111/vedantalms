import React from 'react';
import { ms } from '../../styles/ms';

export const errorText = (error: any, fallback: string): string => error?.response?.data?.message || fallback;

export const dangerButton = `${ms.btnPrimary} !bg-red-700 !text-white hover:!bg-red-800`;

export function SectionHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="mb-5">
      <h2 className="ms-display text-[30px]">{title}</h2>
      {children && <p className="mt-2 max-w-[62ch] text-[16px] leading-snug text-ms-muted">{children}</p>}
    </header>
  );
}

/** One line of a sheet: what it is on the left, its control on the right. */
export function SettingRow({ title, detail, children }: { title: string; detail: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-5 sm:px-6">
      <div className="min-w-[200px] flex-1">
        <h3 className="text-[17px] font-semibold leading-snug">{title}</h3>
        <p className="mt-0.5 max-w-[58ch] text-[15px] leading-snug text-ms-muted">{detail}</p>
      </div>
      {children}
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-[16px] leading-snug text-red-700 dark:text-red-300">
      {children}
    </p>
  );
}

export function LoadProblem({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-lg bg-ms-sunk px-6 py-8">
      <h3 className={ms.h3}>{title}</h3>
      <p className={`${ms.body} mt-1`}>Check your connection, then try again.</p>
      <button type="button" onClick={onRetry} className={`${ms.btnPrimary} mt-5`}>
        Try again
      </button>
    </div>
  );
}

export function LoadingRows({ label, rows = 5 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className={`${ms.sheet} animate-pulse divide-y divide-ms-line motion-reduce:animate-none`}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="space-y-2.5 px-5 py-5 sm:px-6">
          <div className="h-4 w-1/3 rounded bg-ms-sunk" />
          <div className="h-4 w-1/2 rounded bg-ms-sunk" />
        </div>
      ))}
    </div>
  );
}
