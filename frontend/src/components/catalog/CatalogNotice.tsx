import React from 'react';
import { ms } from '../../styles/ms';

/** A message in place of catalog content: nothing here yet, nothing found, or it didn't load. */
export function CatalogNotice({
  heading,
  detail,
  role,
  children,
}: {
  heading: string;
  detail: string;
  role?: 'alert';
  children?: React.ReactNode;
}) {
  return (
    <div role={role} className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8">
      <h2 className={ms.h3}>{heading}</h2>
      <p className={`${ms.body} mt-1 max-w-[56ch]`}>{detail}</p>
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}
