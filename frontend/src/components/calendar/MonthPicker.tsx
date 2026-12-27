import React, { useEffect, useState } from 'react';
import {
  addDays,
  addMonths,
  differenceInCalendarWeeks,
  endOfMonth,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** Whole weeks covering the month, or just the week holding `date`. */
export function calendarWeeks(date: Date, span: 'month' | 'week'): Date[][] {
  const first = startOfWeek(span === 'month' ? startOfMonth(date) : date);
  const count = span === 'month' ? differenceInCalendarWeeks(endOfMonth(date), first) + 1 : 1;
  return Array.from({ length: count }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(first, week * 7 + day))
  );
}

interface DayGridProps {
  /** Decides which days are dimmed. */
  month: Date;
  weeks: Date[][];
  selected: Date;
  onSelect: (date: Date) => void;
  /** Colours of the dots under a day. */
  dotsFor?: (date: Date) => string[];
  large?: boolean;
}

export const DayGrid: React.FC<DayGridProps> = ({ month, weeks, selected, onSelect, dotsFor, large }) => {
  const today = new Date();

  return (
    <div>
      <div className="grid grid-cols-7 pb-1" aria-hidden>
        {WEEKDAYS.map((day) => (
          <span key={day} className="text-center text-[14px] text-ms-muted">
            {day}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {weeks.flat().map((date) => {
          const isToday = isSameDay(date, today);
          const isSelected = isSameDay(date, selected);
          const dots = dotsFor?.(date) ?? [];

          return (
            <button
              key={date.toISOString()}
              type="button"
              onClick={() => onSelect(date)}
              aria-label={`${format(date, 'EEEE, MMMM d, yyyy')}${dots.length ? ', has events' : ''}`}
              aria-current={isToday ? 'date' : undefined}
              aria-pressed={isSelected}
              className={`relative flex items-center justify-center rounded-md !p-0 tabular-nums transition-colors ${
                large ? 'h-12 pb-1.5 text-[17px]' : 'h-9 text-[15px]'
              } ${
                isToday
                  ? 'bg-ms-accent font-semibold text-ms-on-accent'
                  : isSelected
                    ? 'bg-ms-sunk font-semibold text-ms-ink'
                    : `hover:bg-ms-sunk ${isSameMonth(date, month) ? 'text-ms-ink' : 'text-ms-muted/70'}`
              } ${isSelected ? 'ring-1 ring-inset ring-ms-accent' : ''}`}
            >
              {format(date, 'd')}
              {dots.length > 0 && (
                <span className="absolute bottom-1.5 flex gap-1" aria-hidden>
                  {dots.map((color) => (
                    <span
                      key={color}
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: isToday ? 'currentColor' : color }}
                    />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/** Small month for jumping around. Browsing its months leaves the main calendar where it is. */
const MonthPicker: React.FC<{ selected: Date; onSelect: (date: Date) => void }> = ({ selected, onSelect }) => {
  const [month, setMonth] = useState(selected);

  useEffect(() => setMonth(selected), [selected]);

  const arrow =
    'inline-flex h-9 w-9 items-center justify-center rounded-md !p-0 text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink';

  return (
    <section aria-label="Jump to a date">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[17px] font-semibold text-ms-ink" aria-live="polite">
          {format(month, 'MMMM yyyy')}
        </h2>
        <div className="flex">
          <button type="button" className={arrow} onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">
            <ChevronLeft className="h-[18px] w-[18px]" aria-hidden />
          </button>
          <button type="button" className={arrow} onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">
            <ChevronRight className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>
      </div>
      <DayGrid month={month} weeks={calendarWeeks(month, 'month')} selected={selected} onSelect={onSelect} />
    </section>
  );
};

export default MonthPicker;
