import React from 'react';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import { inkOn } from '../../utils/brandPalette';

export type GroupTileProps = {
  to: string;
  name: string;
  course?: string;
  /** The course colour. */
  color: string;
  /** Short facts such as "3 groups, 8 students". */
  details: string[];
  layout: 'grid' | 'list';
};

/** The course colour, pulled towards the text colour so pale ones stay readable in light and dark mode. */
const readable = (color: string) => `color-mix(in srgb, ${color} 60%, rgb(var(--ms-ink)))`;

// The link covers the whole tile, so a click anywhere opens it.
const LINK = '!p-0 after:absolute after:inset-0 after:rounded-lg focus-visible:!outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-ms-accent';

/** A group set or a group on the Groups page. Needs `.ms-theme` around it. */
export function GroupTile({ to, name, course, color, details, layout }: GroupTileProps) {
  const title = (
    <Link to={to} className={LINK} style={{ color: readable(color) }}>
      {name}
    </Link>
  );
  const facts = details.map((line) => (
    <p key={line} className="text-[15px] leading-snug text-ms-muted">
      {line}
    </p>
  ));

  if (layout === 'list') {
    return (
      <li className="relative flex items-center gap-4 px-4 py-4 transition-colors hover:bg-ms-sunk sm:px-5">
        <span aria-hidden className="h-11 w-2 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
        <div className="min-w-0 flex-1 gap-6 sm:flex sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="break-words text-[17px] font-semibold leading-snug">{title}</h2>
            {course && <p className="break-words text-[15px] leading-snug text-ms-muted">{course}</p>}
          </div>
          <div className="mt-1 shrink-0 tabular-nums sm:mt-0 sm:text-right">{facts}</div>
        </div>
      </li>
    );
  }

  return (
    <li className="relative flex flex-col overflow-hidden rounded-lg border border-ms-line bg-ms-page transition-colors hover:border-ms-muted">
      <div className="flex h-20 justify-end p-3" style={{ backgroundColor: color, color: inkOn(color) }}>
        <Users className="h-[18px] w-[18px]" aria-hidden />
      </div>
      <div className="flex flex-1 flex-col px-4 pb-4 pt-3.5">
        <h2 className="break-words text-[18px] font-semibold leading-snug">{title}</h2>
        {course && <p className="mt-0.5 line-clamp-2 break-words text-[15px] leading-snug text-ms-muted">{course}</p>}
        <div className="mt-auto pt-4 tabular-nums">{facts}</div>
      </div>
    </li>
  );
}
