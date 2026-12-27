import React, { useState } from 'react';
import { DAY_SHORT, periodRunsOnDay, type Period } from '../../pages/registrar/timetableApi';
import { ms } from '../../styles/ms';

export const DAY_LONG = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export type TimetableEntry = {
  day: number;
  periodIndex: number;
  subject: string;
  /** Class for teachers, teacher for students. */
  who?: string;
  room?: string;
  /** Standing in for another teacher, today only. */
  cover?: boolean;
  reason?: string;
};

type WeekTimetableProps = {
  days: number[];
  periods: Period[];
  entries: TimetableEntry[];
  today: number;
  /** Clock time as HH:MM, to mark the class happening now. */
  now: string;
};

const periodName = (period: Period, position: number) => {
  const label = period.label?.trim();
  if (!label) return period.isBreak ? 'Break' : `Period ${position + 1}`;
  return /^\d+$/.test(label) ? `Period ${label}` : label;
};

const isNow = (period: Period, now: string) => period.start <= now && now < period.end;

function ClassBlock({ entry, current }: { entry: TimetableEntry; current: boolean }) {
  const quiet = current ? 'text-ms-on-accent' : 'text-ms-muted';
  return (
    <div
      className={`flex-1 rounded-md px-3.5 py-3 ${current ? 'bg-ms-accent text-ms-on-accent' : 'bg-ms-sunk text-ms-ink'}`}
    >
      <p className="break-words text-[17px] font-semibold leading-snug">{entry.subject || 'Class'}</p>
      {entry.who && <p className={`break-words text-[15px] leading-snug ${quiet}`}>{entry.who}</p>}
      {entry.room && <p className={`break-words text-[15px] leading-snug ${quiet}`}>Room {entry.room.replace(/^room\s+/i, '')}</p>}
      {entry.cover && (
        <p className={`mt-1 text-[15px] font-semibold leading-snug ${current ? '' : 'text-amber-800 dark:text-amber-300'}`}>
          Cover{entry.reason ? `: ${entry.reason}` : ''}
        </p>
      )}
      {current && <span className="sr-only">Happening now</span>}
    </div>
  );
}

/** The whole week as a table on wide screens; one day at a time on phones and tablets. */
export function WeekTimetable({ days, periods, entries, today, now }: WeekTimetableProps) {
  const [chosenDay, setChosenDay] = useState<number | null>(null);
  // On a day off, open the next school day.
  const day = chosenDay ?? (days.includes(today) ? today : days.find((weekday) => weekday > today) ?? days[0]);

  const entriesAt = (weekday: number, period: Period) =>
    entries.filter((entry) => entry.day === weekday && entry.periodIndex === period.index);
  const runs = (period: Period, weekday: number) => periodRunsOnDay(period, weekday, days);

  const names = new Map<number, string>();
  let lessons = 0;
  periods.forEach((period) => {
    names.set(period.index, periodName(period, lessons));
    if (!period.isBreak) lessons += 1;
  });

  const time = (period: Period) => (
    <>
      <span className="block text-[16px] font-semibold leading-snug text-ms-ink">{names.get(period.index)}</span>
      <span className="block whitespace-nowrap text-[15px] font-normal leading-snug tabular-nums text-ms-muted">
        {period.start} – {period.end}
      </span>
    </>
  );

  return (
    <>
      <div className="hidden overflow-x-auto rounded-lg border border-ms-line lg:block">
        <table className="w-full min-w-[860px] table-fixed border-collapse text-left">
          <caption className="sr-only">Weekly timetable</caption>
          <thead>
            <tr className="border-b border-ms-line">
              <th scope="col" className="w-[150px] px-5 py-4 text-[15px] font-medium text-ms-muted">
                Time
              </th>
              {days.map((weekday) => (
                <th
                  key={weekday}
                  scope="col"
                  aria-current={weekday === today ? 'date' : undefined}
                  className={`border-l border-ms-line px-4 py-4 text-[16px] font-semibold ${
                    weekday === today ? 'text-ms-accent shadow-[inset_0_3px_0_rgb(var(--ms-accent))]' : 'text-ms-ink'
                  }`}
                >
                  {DAY_LONG[weekday]}
                  {weekday === today && <span className="ml-2 text-[15px] font-normal">Today</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ms-line">
            {periods.map((period) => {
              if (period.isBreak && days.every((weekday) => runs(period, weekday))) {
                return (
                  <tr key={period.index}>
                    <th scope="row" className="px-5 py-2.5 text-[15px] font-normal tabular-nums text-ms-muted">
                      {period.start} – {period.end}
                    </th>
                    <td colSpan={days.length} className="border-l border-ms-line px-4 py-2.5 text-[15px] text-ms-muted">
                      {names.get(period.index)}
                    </td>
                  </tr>
                );
              }
              return (
                <tr key={period.index}>
                  <th scope="row" className="px-5 py-4 align-top">
                    {time(period)}
                  </th>
                  {days.map((weekday) => {
                    const here = runs(period, weekday) ? entriesAt(weekday, period) : [];
                    return (
                      <td key={weekday} className="h-[104px] border-l border-ms-line p-1.5 align-top">
                        {period.isBreak && runs(period, weekday) && (
                          <p className="px-3 py-2.5 text-[15px] text-ms-muted">Break</p>
                        )}
                        {here.length > 0 ? (
                          <div className="flex min-h-[91px] flex-col gap-1.5">
                            {here.map((entry, index) => (
                              <ClassBlock key={index} entry={entry} current={weekday === today && isNow(period, now)} />
                            ))}
                          </div>
                        ) : (
                          !period.isBreak && <span className="sr-only">No class</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="lg:hidden">
        <div role="group" aria-label="Day" className="flex gap-1">
          {days.map((weekday) => (
            <button
              key={weekday}
              type="button"
              aria-pressed={day === weekday}
              aria-label={`${DAY_LONG[weekday]}${weekday === today ? ', today' : ''}`}
              onClick={() => setChosenDay(weekday)}
              className={`min-w-0 flex-1 rounded-md !px-0 py-3.5 text-center text-[16px] font-medium leading-none transition-colors ${
                day === weekday
                  ? 'bg-ms-accent text-ms-on-accent'
                  : weekday === today
                    ? 'font-semibold text-ms-accent hover:bg-ms-sunk'
                    : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
              }`}
            >
              {DAY_SHORT[weekday]}
            </button>
          ))}
        </div>
        <h2 className={`${ms.h3} mb-3 mt-6`}>
          {DAY_LONG[day]}
          {day === today && <span className="ml-2 text-[16px] font-normal text-ms-muted">Today</span>}
        </h2>
        <ul className={`${ms.sheet} divide-y divide-ms-line`}>
          {periods
            .filter((period) => runs(period, day))
            .map((period) => {
              const here = entriesAt(day, period);
              return (
                <li key={period.index} className="flex items-start gap-3 p-2 pl-4">
                  <div className="w-[104px] shrink-0 py-2.5">{time(period)}</div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    {here.map((entry, index) => (
                      <ClassBlock key={index} entry={entry} current={day === today && isNow(period, now)} />
                    ))}
                    {here.length === 0 && !period.isBreak && (
                      <p className="px-3.5 py-2.5 text-[16px] text-ms-muted">No class</p>
                    )}
                  </div>
                </li>
              );
            })}
        </ul>
      </div>
    </>
  );
}
