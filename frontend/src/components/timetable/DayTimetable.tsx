import React, { useMemo, useState } from 'react';
import { DAY_SHORT, periodRunsOnDay } from '../../pages/registrar/timetableApi';

type Period = { index: number; label?: string; start: string; end: string; isBreak?: boolean; days?: number[] };
type Slot = { day: number; periodIndex: number; subject: string; teacherName?: string };

/** One school week: the same day bar and period cards for parents and students. */
export function DayTimetable({
  schedule,
  slots,
}: {
  schedule: { days?: number[]; periods?: Period[] } | null;
  slots: Slot[];
}) {
  const today = ((new Date().getDay() + 6) % 7) + 1;
  const [day, setDay] = useState(today);
  const days = schedule?.days?.length ? schedule.days : [1, 2, 3, 4, 5, 6];
  const periods = useMemo(
    () => (schedule?.periods || []).filter((period) => periodRunsOnDay(period, day, days)),
    [schedule, day, days]
  );
  const onDay = useMemo(() => new Map(slots.filter((slot) => slot.day === day).map((slot) => [slot.periodIndex, slot])), [slots, day]);

  if (!slots.length) return <p className="text-[16px] text-ms-muted">The timetable is not ready yet.</p>;

  const classCount = periods.filter((period) => !period.isBreak && onDay.has(period.index)).length;
  return (
    <div className="space-y-4">
      <div
        className="flex flex-wrap gap-1 border-b border-ms-line sm:flex-nowrap sm:overflow-x-auto"
        role="tablist"
        aria-label="Day"
      >
        {days.map((weekday) => (
          <button
            key={weekday}
            type="button"
            role="tab"
            aria-selected={day === weekday}
            className={`shrink-0 border-b-2 px-3 py-2 text-[16px] font-medium ${day === weekday ? 'border-ms-accent text-ms-ink' : 'border-transparent text-ms-muted hover:text-ms-ink'}`}
            onClick={() => setDay(weekday)}
          >
            {DAY_SHORT[weekday]}
            {weekday === today ? ' · Today' : ''}
          </button>
        ))}
      </div>
      <p className="text-[16px] text-ms-muted">
        {DAY_SHORT[day]}
        {day === today ? ' · Today' : ''}
        {' · '}
        {classCount === 0 ? 'No classes' : classCount === 1 ? '1 class' : `${classCount} classes`}
      </p>
      <ul className="divide-y divide-ms-line overflow-hidden rounded-lg border border-ms-line">
        {periods.map((period, index) => {
          const slot = onDay.get(period.index);
          const title = period.isBreak ? period.label || 'Break' : slot?.subject || 'No class';
          const detail = period.isBreak ? 'Break' : slot?.teacherName || '';
          const quiet = period.isBreak || !slot;
          return (
            <li key={period.index} className="flex items-start gap-4 px-4 py-3">
              <div className="w-[5.5rem] shrink-0">
                <div className="text-[15px] text-ms-muted">Period {period.label || index + 1}</div>
                <div className="mt-0.5 text-[16px] font-medium tabular-nums text-ms-ink">{period.start}</div>
                <div className="text-[15px] tabular-nums text-ms-muted">{period.end}</div>
              </div>
              <div className="min-w-0 flex-1 border-l border-ms-line pl-4">
                <div className={`text-[16px] ${quiet ? 'font-medium text-ms-muted' : 'font-semibold text-ms-ink'}`}>{title}</div>
                <div className="text-[15px] text-ms-muted">{detail || '\u00a0'}</div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
