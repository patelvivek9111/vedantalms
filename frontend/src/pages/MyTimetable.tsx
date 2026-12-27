import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { format, getISODay } from 'date-fns';
import { BellSchedule, Slot, periodRunsOnDay, timetableApi } from './registrar/timetableApi';
import { errorMessage } from './registrar/sisPeopleApi';
import { useAuth } from '../contexts/AuthContext';
import MobileTopNav from '../components/common/MobileTopNav';
import { BurgerMenu } from '../components/layout/BurgerMenu';
import { DAY_LONG, WeekTimetable, type TimetableEntry } from '../components/timetable/WeekTimetable';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

type MyWeek = { schedule: BellSchedule | null; slots: Slot[]; cover: (Slot & { reason?: string })[] };

const SCHOOL_WEEK = [1, 2, 3, 4, 5, 6];

/** Own week for teachers and students, with today's cover for teachers. */
export function MyTimetable() {
  const { user } = useAuth();
  const isStudent = user?.role === 'student';
  const [clock, setClock] = useState(() => new Date());
  const [data, setData] = useState<MyWeek | null>(null);
  const [error, setError] = useState('');
  const [showBurgerMenu, setShowBurgerMenu] = useState(false);

  // The local date: the UTC one is still yesterday during an early morning in India.
  const date = format(clock, 'yyyy-MM-dd');
  const now = format(clock, 'HH:mm');
  const today = getISODay(clock);

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(() => {
    setError('');
    timetableApi
      .mine(date)
      .then((res) => setData(res.data))
      .catch((err) => setError(errorMessage(err, 'Check your connection, then try again.')));
  }, [date]);
  useEffect(load, [load]);

  const days = data?.schedule?.days?.length ? data.schedule.days : SCHOOL_WEEK;
  const periods = useMemo(
    () => [...(data?.schedule?.periods ?? [])].sort((a, b) => a.start.localeCompare(b.start)),
    [data]
  );
  const entries = useMemo<TimetableEntry[]>(() => {
    const toEntry = (slot: Slot): TimetableEntry => ({
      day: slot.day,
      periodIndex: slot.periodIndex,
      subject: slot.subject,
      who: isStudent ? slot.teacherName : slot.classLabel,
      room: slot.room,
    });
    return [
      ...(data?.slots ?? []).map(toEntry),
      ...(data?.cover ?? []).map((slot) => ({ ...toEntry(slot), day: today, cover: true, reason: slot.reason })),
    ];
  }, [data, isStudent, today]);

  const todaysClasses = periods
    .filter((period) => !period.isBreak && periodRunsOnDay(period, today, days))
    .flatMap((period) =>
      entries
        .filter((entry) => entry.day === today && entry.periodIndex === period.index)
        .map((entry) => ({ ...entry, start: period.start, end: period.end }))
    );
  const current = todaysClasses.find((item) => item.start <= now && now < item.end);
  const next = todaysClasses.find((item) => item.start > now);

  const ready = periods.length > 0 && entries.length > 0;
  const count = todaysClasses.length;
  const summary = count === 0 ? 'no classes today' : `${count} ${count === 1 ? 'class' : 'classes'} today`;

  const status = (label: string, item: (typeof todaysClasses)[number], when: string) => (
    <div className="min-w-0 flex-1 px-5 py-4">
      <p className="text-[15px] text-ms-muted">
        {label}, <span className="tabular-nums">{when}</span>
      </p>
      <p className="mt-0.5 break-words text-[19px] font-semibold leading-snug text-ms-ink">
        {[item.subject, item.who].filter(Boolean).join(', ')}
      </p>
    </div>
  );

  let content: React.ReactNode;
  if (error && !data) {
    content = (
      <div className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8" role="alert">
        <h2 className={ms.h3}>Your timetable didn't load</h2>
        <p className={`${ms.body} mt-1`}>{error}</p>
        <button type="button" onClick={load} className={`${ms.btnPrimary} mt-5`}>
          Try again
        </button>
      </div>
    );
  } else if (!data) {
    content = (
      <div className={`${ms.sheet} divide-y divide-ms-line`} role="status" aria-label="Loading timetable">
        {[1, 2, 3, 4, 5].map((row) => (
          <div key={row} className="flex animate-pulse gap-3 p-4 motion-reduce:animate-none">
            <span className="h-16 w-28 shrink-0 rounded-md bg-ms-sunk" />
            <span className="h-16 flex-1 rounded-md bg-ms-sunk" />
            <span className="hidden h-16 flex-1 rounded-md bg-ms-sunk lg:block" />
            <span className="hidden h-16 flex-1 rounded-md bg-ms-sunk lg:block" />
          </div>
        ))}
      </div>
    );
  } else if (!ready) {
    content = (
      <div className="rounded-lg bg-ms-sunk px-6 py-8 sm:px-8">
        <h2 className={ms.h3}>Your timetable isn't ready yet</h2>
        <p className={`${ms.body} mt-1`}>Your classes appear here once the school office adds them.</p>
      </div>
    );
  } else {
    content = (
      <>
        {(current || next) && (
          <section
            aria-label="Now and next"
            className={`${ms.sheet} mb-5 flex flex-col divide-y divide-ms-line sm:flex-row sm:divide-x sm:divide-y-0`}
          >
            {current && status('Now', current, `until ${current.end}`)}
            {next && status('Next', next, `at ${next.start}`)}
          </section>
        )}
        <WeekTimetable days={days} periods={periods} entries={entries} today={today} now={now} />
      </>
    );
  }

  return (
    <div className="ms-theme ms-app ms-app-page flex-1 bg-ms-page text-ms-ink">
      <MobileTopNav title="My timetable" leftAction="user" onLeftActionClick={() => setShowBurgerMenu(true)} />
      <BurgerMenu showBurgerMenu={showBurgerMenu} setShowBurgerMenu={setShowBurgerMenu} />

      <div className="mx-auto w-full max-w-[1440px] px-4 pb-8 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
        <header className="mb-6">
          <h1 className="ms-display hidden text-[44px] lg:block">My timetable</h1>
          <p className="text-[17px] text-ms-muted lg:mt-3">
            {DAY_LONG[today]}, {format(clock, 'MMMM d')}
            {ready && `, ${summary}`}
          </p>
        </header>
        {content}
      </div>
    </div>
  );
}

export default MyTimetable;
