import React from 'react';
import { Link } from 'react-router-dom';
import { Laptop, Smartphone } from 'lucide-react';

export function ComputerRequired({
  title,
  message,
  instead,
  homePath = '/dashboard',
}: {
  title: string;
  message: string;
  instead?: { label: string; to: string };
  homePath?: string;
}) {
  return (
    <div className="flex min-h-[calc(100dvh-8rem)] items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-lg dark:border-gray-700 dark:bg-gray-800 sm:p-8">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950/40">
          <div className="relative">
            <Smartphone className="h-7 w-7 text-amber-700 dark:text-amber-400" aria-hidden />
            <Laptop
              className="absolute -bottom-1 -right-2 h-4 w-4 text-gray-500 dark:text-gray-400"
              aria-hidden
            />
          </div>
        </div>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100 sm:text-2xl">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-gray-600 dark:text-gray-400">{message}</p>
        <Link
          to={homePath}
          className="mt-6 inline-flex w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          Back
        </Link>
        {instead && (
          <Link to={instead.to} className="mt-2 inline-flex w-full items-center justify-center px-4 py-3 text-base font-medium text-gray-900 underline underline-offset-4 dark:text-gray-100">
            {instead.label}
          </Link>
        )}
      </div>
    </div>
  );
}
