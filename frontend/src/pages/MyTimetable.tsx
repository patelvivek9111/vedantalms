import React, { useEffect, useState } from 'react';
import { Slot, BellSchedule, timetableApi } from './registrar/timetableApi';
import { errorMessage } from './registrar/sisPeopleApi';
import { useAuth } from '../contexts/AuthContext';
import { DayTimetable } from '../components/timetable/DayTimetable';
import { lms } from '../styles/lmsPage';

/** Own timetable: day view (same chrome as parent/student) plus cover for teachers. */
export function MyTimetable() {
  const { user } = useAuth();
  const teacher = user?.role !== 'student';
  const today = new Date().toISOString().slice(0, 10);
  const [data, setData] = useState<{ schedule: BellSchedule | null; slots: Slot[]; cover: (Slot & { reason?: string })[] } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    timetableApi
      .mine(today)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load your timetable')));
  }, [today]);

  const daySlots =
    data?.slots.map((s) => ({
      day: s.day,
      periodIndex: s.periodIndex,
      subject: s.subject,
      // Teachers see class / room; students see teacher name from the API.
      teacherName: teacher ? [s.classLabel, s.room].filter(Boolean).join(' · ') : s.teacherName,
    })) || [];

  return (
    <div className={lms.page}>
      <div>
        <h1 className={lms.title}>My timetable</h1>
        {teacher && <p className={lms.subtitle}>Your periods for each day, including any cover you are doing today.</p>}
      </div>
      {error && <div className={lms.alertError}>{error}</div>}
      {data && data.cover.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100">
          <strong className="font-semibold">Cover today</strong>
          <ul className="mt-1 list-inside list-disc text-amber-800 dark:text-amber-200">
            {data.cover.map((c) => (
              <li key={`${c.periodIndex}-${c.classLabel}`}>
                Period {c.periodIndex + 1}: {c.classLabel} · {c.subject}
                {c.reason ? ` (${c.reason})` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data && <DayTimetable schedule={data.schedule} slots={daySlots} />}
    </div>
  );
}

export default MyTimetable;
