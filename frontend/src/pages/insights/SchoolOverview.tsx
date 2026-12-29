import React from 'react';
import { useRegistrarMode } from '../registrar/useRegistrarMode';
import { ru } from '../registrar/registrarUi';
import { OverviewPanel } from './Insights';

/** The school in numbers: students, attendance, fees and admissions. */
export function SchoolOverview() {
  const { modules, loading } = useRegistrarMode();
  return (
    <div className={ru.page}>
      <div>
        <h2 className={ru.title}>School overview</h2>
        <p className={ru.subtitle}>Students, attendance, fees and admissions as they stand now.</p>
      </div>
      {!loading && <OverviewPanel modules={modules} />}
    </div>
  );
}
