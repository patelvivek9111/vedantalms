import React from 'react';
import { PRIORITIES, priorityLabel, type Priority } from '../helpApi';
import { dueIn } from './deskTime';

/** Rising bars beside the word, so a long list can be scanned without reading it. */
export function PriorityMark({ priority }: { priority: Priority }) {
  const level = PRIORITIES.length - PRIORITIES.findIndex((p) => p.id === priority);
  return (
    <span className={`inline-flex items-center gap-2 self-start whitespace-nowrap ${level >= 3 ? 'font-semibold text-ms-ink' : 'text-ms-muted'}`}>
      <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden className="shrink-0">
        {[1, 2, 3, 4].map((n) => (
          <rect key={n} x={(n - 1) * 4} y={14 - n * 3.5} width="3" height={n * 3.5} rx="0.75" className={n <= level ? 'fill-ms-ink' : 'fill-ms-line'} />
        ))}
      </svg>
      {priorityLabel(priority)}
    </span>
  );
}

export function DueTime({ at, className = '' }: { at?: string | null; className?: string }) {
  const due = dueIn(at);
  if (!due) return null;
  const tone = { late: 'font-semibold text-red-700 dark:text-red-300', soon: 'font-semibold text-amber-800 dark:text-amber-300', later: 'text-ms-muted' }[due.tone];
  return (
    <time dateTime={at!} title={new Date(at!).toLocaleString()} className={`whitespace-nowrap ${tone} ${className}`}>
      {due.text}
    </time>
  );
}
