import React, { useEffect, useMemo, useState } from 'react';
import { ru } from './registrarUi';
import { ClassGroup, currentAcademicYear, timetableApi } from './timetableApi';
import { errorMessage } from './sisPeopleApi';

function classKey(classLevel: string, section: string) {
  return `${String(classLevel || '').trim()}|${String(section || '').trim()}`;
}

function classLabel(classLevel: string, section: string) {
  const level = String(classLevel || '').trim();
  const sec = String(section || '').trim();
  if (!level) return '';
  return sec ? `${level}-${sec}` : level;
}

/**
 * Place a student in a real Timetable class (e.g. 8-A), not free-typed text.
 * Saves the same classLevel + section fields the rest of SIS already uses.
 */
export function ClassGroupFields({
  classLevel,
  section,
  onChange,
  required = false,
  label = 'Class',
}: {
  classLevel: string;
  section: string;
  onChange: (next: { classLevel: string; section: string }) => void;
  required?: boolean;
  label?: string;
}) {
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [error, setError] = useState('');
  const year = currentAcademicYear();
  const selected = classKey(classLevel, section);
  const known = useMemo(() => new Set(classes.map((c) => classKey(c.classLevel, c.section))), [classes]);
  const orphan = Boolean(classLevel.trim()) && !known.has(selected);

  useEffect(() => {
    timetableApi
      .classes(year)
      .then((r) => setClasses(Array.isArray(r?.data) ? r.data : []))
      .catch((err) => setError(errorMessage(err, 'Could not load classes')));
  }, [year]);

  return (
    <label className={ru.label}>
      {label}
      <select
        className={ru.select}
        aria-label={label}
        required={required}
        value={orphan ? `__orphan__:${selected}` : selected}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) {
            onChange({ classLevel: '', section: '' });
            return;
          }
          if (v.startsWith('__orphan__:')) return;
          const [level, sec = ''] = v.split('|');
          onChange({ classLevel: level || '', section: sec || '' });
        }}
      >
        <option value="">{required ? 'Select a class' : 'Not placed in a class'}</option>
        {orphan && (
          <option value={`__orphan__:${selected}`} disabled>
            Current: {classLabel(classLevel, section)} (not in Timetable — pick a class below)
          </option>
        )}
        {classes.map((c) => (
          <option key={c._id} value={classKey(c.classLevel, c.section)}>
            {c.label || classLabel(c.classLevel, c.section)}
            {c.academicYear ? ` · ${c.academicYear}` : ''}
          </option>
        ))}
      </select>
      {!classes.length && !error && (
        <p className="mt-1 text-xs text-gray-500">Set up classes under Classes → Timetable first.</p>
      )}
      {orphan && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          This record’s class does not match a Timetable class. Choose 8-A, 8-B, or another set-up class.
        </p>
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </label>
  );
}

/** Filter control: pick one Timetable class level (or leave blank for all). */
export function ClassLevelFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (classLevel: string) => void;
}) {
  const [levels, setLevels] = useState<string[]>([]);
  useEffect(() => {
    timetableApi
      .classLevels(currentAcademicYear())
      .then((r) => setLevels(Array.isArray(r?.data) ? r.data : []))
      .catch(() => setLevels([]));
  }, []);

  return (
    <label className={`${ru.label} w-28`}>
      Class
      <select className={ru.select} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Filter by class">
        <option value="">All</option>
        {levels.map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
