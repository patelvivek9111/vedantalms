import React from 'react';
import type { SupportSettings } from './helpApi';
import { helpUi } from './helpUi';

/** The contact details a school admin entered. Shows nothing until there are some. */
export function SchoolContact({ settings }: { settings: SupportSettings | null }) {
  if (!settings) return null;
  const { contactName, phone, email, hours, note, links, schoolName } = settings;
  if (!contactName && !phone && !email && !hours && !note && links.length === 0) return null;
  return (
    <div>
      <h2 className={helpUi.h2}>{schoolName || 'Your school'}</h2>
      <div className="mt-2 space-y-1.5 border-t border-ms-line pt-3 text-[16px] leading-normal text-ms-ink">
        {contactName && <p>{contactName}</p>}
        {phone && (
          <p>
            <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={helpUi.link}>
              {phone}
            </a>
          </p>
        )}
        {email && (
          <p className="break-words">
            <a href={`mailto:${email}`} className={helpUi.link}>
              {email}
            </a>
          </p>
        )}
        {hours && <p className="text-ms-muted">{hours}</p>}
        {note && <p className="whitespace-pre-line text-ms-muted">{note}</p>}
        {links.map((l) => (
          <p key={l.url}>
            <a href={l.url} target="_blank" rel="noopener noreferrer" className={helpUi.link}>
              {l.label}
            </a>
          </p>
        ))}
      </div>
    </div>
  );
}
