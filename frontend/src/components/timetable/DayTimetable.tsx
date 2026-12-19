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

  if (!slots.length) return <p className="text-sm text-gray-500 dark:text-gray-400">The timetable is not ready yet.</p>;

  const classCount = periods.filter((period) => !period.isBreak && onDay.has(period.index)).length;
  return (
    <div className="space-y-3">
      <div
        className="grid gap-1 rounded-xl bg-gray-100 p-1 dark:bg-gray-800"
        style={{ gridTemplateColumns: `repeat(${Math.max(days.length, 1)}, minmax(0, 1fr))` }}
        role="tablist"
        aria-label="Day"
      >
        {days.map((weekday) => (
          <button
            key={weekday}
            type="button"
            role="tab"
            aria-selected={day === weekday}
            className={`rounded-lg px-1 py-1.5 text-center text-sm font-medium transition ${day === weekday ? 'bg-blue-600 text-white shadow-sm dark:bg-blue-500' : 'text-gray-600 hover:bg-white/70 dark:text-gray-300 dark:hover:bg-gray-700'}`}
            onClick={() => setDay(weekday)}
          >
            {DAY_SHORT[weekday]}
            <span className={`mx-auto mt-1 block h-1 w-1 rounded-full ${weekday === today ? (day === weekday ? 'bg-white' : 'bg-blue-600 dark:bg-blue-300') : 'bg-transparent'}`} />
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {DAY_SHORT[day]}
        {day === today ? ' · Today' : ''}
        {' · '}
        {classCount === 0 ? 'No classes' : classCount === 1 ? '1 class' : `${classCount} classes`}
      </p>
      <ul className="space-y-2">
        {periods.map((period, index) => {
          const slot = onDay.get(period.index);
          const title = period.isBreak ? period.label || 'Break' : slot?.subject || 'No class';
          const detail = period.isBreak ? 'Break' : slot?.teacherName || '';
          const quiet = period.isBreak || !slot;
          return (
            <li key={period.index} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-3 shadow-sm dark:border-gray-700 dark:bg-gray-800">
              <div className="w-[4.5rem] shrink-0">
                <div className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Period {period.label || index + 1}</div>
                <div className="mt-0.5 text-sm font-medium tabular-nums text-gray-800 dark:text-gray-100">{period.start}</div>
                <div className="text-xs tabular-nums text-gray-400">{period.end}</div>
              </div>
              <div className={`min-h-[2.5rem] min-w-0 flex-1 border-l pl-3 ${quiet ? 'border-gray-100 dark:border-gray-700' : 'border-blue-200 dark:border-blue-900'}`}>
                <div className={`truncate text-sm ${quiet ? 'font-medium text-gray-400 dark:text-gray-500' : 'font-semibold text-gray-900 dark:text-gray-50'}`}>{title}</div>
                <div className="truncate text-xs text-gray-500 dark:text-gray-400">{detail || '\u00a0'}</div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
