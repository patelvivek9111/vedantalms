import React, { useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { CALENDAR_COLORS, CalendarOption } from './types';

/** Longer lists start folded so the panel below stays in reach. */
const FOLDED_COUNT = 6;

interface CalendarListProps {
  options: CalendarOption[];
  hidden: string[];
  onToggle: (id: string) => void;
  onColorChange: (id: string, color: string) => void;
  /** Keeps input ids unique when the list is on the page twice. */
  idPrefix: string;
  showAll?: boolean;
}

const CalendarList: React.FC<CalendarListProps> = ({
  options,
  hidden,
  onToggle,
  onColorChange,
  idPrefix,
  showAll = false,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [colorOpenFor, setColorOpenFor] = useState<string | null>(null);

  const folds = !showAll && options.length > FOLDED_COUNT + 1;
  const visible = folds && !expanded ? options.slice(0, FOLDED_COUNT) : options;

  return (
    <div>
      <ul>
        {visible.map((option) => {
          const inputId = `${idPrefix}-${option.id}`;
          const colorOpen = colorOpenFor === option.id;

          return (
            <li key={option.id}>
              <div className="group flex items-center gap-1">
                <label
                  htmlFor={inputId}
                  className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-2 text-[16px] leading-snug text-ms-ink"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={!hidden.includes(option.id)}
                    onChange={() => onToggle(option.id)}
                    className="mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer"
                    style={{ accentColor: option.color }}
                  />
                  <span className="min-w-0 break-words">{option.label}</span>
                </label>
                <button
                  type="button"
                  onClick={() => setColorOpenFor(colorOpen ? null : option.id)}
                  aria-expanded={colorOpen}
                  aria-label={`Change colour of ${option.label}`}
                  title="Change colour"
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md !p-0 text-ms-muted transition hover:bg-ms-sunk hover:text-ms-ink focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
                    colorOpen ? 'opacity-100' : 'opacity-0'
                  }`}
                >
                  <Palette className="h-[17px] w-[17px]" aria-hidden />
                </button>
              </div>

              {colorOpen && (
                <div
                  role="group"
                  aria-label={`Colour of ${option.label}`}
                  className="mb-2 grid grid-cols-5 gap-2 rounded-md bg-ms-sunk p-3"
                >
                  {CALENDAR_COLORS.map(({ name, value }) => {
                    const chosen = value.toLowerCase() === option.color.toLowerCase();
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => {
                          onColorChange(option.id, value);
                          setColorOpenFor(null);
                        }}
                        aria-label={name}
                        aria-pressed={chosen}
                        title={name}
                        className="flex h-9 items-center justify-center rounded-md !p-0 text-white"
                        style={{ backgroundColor: value }}
                      >
                        {chosen && <Check className="h-[18px] w-[18px]" strokeWidth={3} aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {folds && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="mt-1 rounded-md px-0 py-1.5 text-[15px] font-semibold text-ms-accent underline-offset-4 hover:underline"
        >
          {expanded ? 'Show fewer' : `Show all ${options.length}`}
        </button>
      )}
    </div>
  );
};

export default CalendarList;
