import React from 'react';
import { Link } from 'react-router-dom';
import { helpUi } from './helpUi';

const MARKS = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/;

/** Renders the two marks guides use: **button names** and [links](/path). */
export function RichText({ children }: { children: string }) {
  return (
    <>
      {children.split(MARKS).map((part, i) => {
        if (part.startsWith('**')) {
          return (
            <strong key={i} className="font-semibold text-ms-ink">
              {part.slice(2, -2)}
            </strong>
          );
        }
        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
        if (link) {
          return (
            <Link key={i} to={link[2]} className={helpUi.link}>
              {link[1]}
            </Link>
          );
        }
        return part;
      })}
    </>
  );
}
