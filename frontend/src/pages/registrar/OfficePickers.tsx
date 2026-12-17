import React, { useEffect, useRef, useState } from 'react';
import { registrarGet } from './registrarApi';
import { ru } from './registrarUi';

/**
 * Search boxes that replace "type the database ID" fields in the Office.
 * Staff type a name, admission number, email, course title or code, and pick from the matches.
 */

export type AccountMatch = {
  _id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  studentProfile?: { admissionNumber?: string; studentId?: string };
};

export type CourseMatch = {
  _id: string;
  title?: string;
  catalog?: { courseCode?: string };
  instructor?: { firstName?: string; lastName?: string } | null;
  published?: boolean;
};

export const accountLabel = (s: AccountMatch) => {
  const name = `${s.firstName || ''} ${s.lastName || ''}`.trim() || s.email || 'Student';
  const extra = [s.studentProfile?.admissionNumber && `Adm ${s.studentProfile.admissionNumber}`, s.email].filter(Boolean).join(' · ');
  return extra ? `${name} (${extra})` : name;
};

export const courseLabel = (c: CourseMatch) => {
  const code = c.catalog?.courseCode;
  const teacher = c.instructor ? `${c.instructor.firstName || ''} ${c.instructor.lastName || ''}`.trim() : '';
  return [code ? `${code} · ${c.title || 'Course'}` : c.title || 'Course', teacher && `with ${teacher}`].filter(Boolean).join(' ');
};

type PickerProps<T> = {
  label: string;
  placeholder: string;
  search: (q: string) => Promise<T[]>;
  describe: (item: T) => string;
  onPick: (item: T | null) => void;
  picked?: T | null;
  /** Keep the box open after a pick (for adding several). */
  multi?: boolean;
  required?: boolean;
  className?: string;
};

function SearchPicker<T extends { _id: string }>({ label, placeholder, search, describe, onPick, picked, multi, required, className }: PickerProps<T>) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const seq = useRef(0);

  // Search as the person types (from 2 characters), dropping answers that come back out of order.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setRows([]);
      return;
    }
    const mine = ++seq.current;
    const t = setTimeout(() => {
      search(term)
        .then((r) => {
          if (mine === seq.current) {
            setRows(r);
            setError('');
            setOpen(true);
          }
        })
        .catch(() => mine === seq.current && setError('Search failed. Try again.'));
    }, 250);
    return () => clearTimeout(t);
  }, [q, search]);

  if (picked && !multi) {
    return (
      <div className={className}>
        <span className={ru.label}>{label}</span>
        <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-slate-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-slate-100">
          <span className="min-w-0 truncate">{describe(picked)}</span>
          <button type="button" className={ru.link} onClick={() => onPick(null)}>
            Change
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative ${className || ''}`}>
      <label className={ru.label}>
        {label}
        <input
          className={ru.input}
          placeholder={placeholder}
          value={q}
          role="combobox"
          aria-expanded={open && rows.length > 0}
          aria-autocomplete="list"
          required={required && !picked}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => rows.length && setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
            if (e.key === 'Enter' && rows.length) {
              e.preventDefault();
              onPick(rows[0]);
              setQ(multi ? '' : q);
              setOpen(false);
            }
          }}
        />
      </label>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      {open && q.trim().length >= 2 && (
        <ul role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {rows.map((r) => (
            <li key={r._id} role="option" aria-selected={false}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left hover:bg-sky-50 dark:hover:bg-slate-800"
                onClick={() => {
                  onPick(r);
                  setQ(multi ? '' : q);
                  setOpen(false);
                }}
              >
                {describe(r)}
              </button>
            </li>
          ))}
          {!rows.length && <li className="px-3 py-2 text-slate-500">No matches.</li>}
        </ul>
      )}
    </div>
  );
}

export const searchStudentAccounts = async (q: string) =>
  (await registrarGet<{ data: AccountMatch[] }>('/api/registrar/students/search', { q, limit: '15' })).data || [];

export const searchCourses = async (q: string) =>
  (await registrarGet<{ data: CourseMatch[] }>('/api/registrar/courses/search', { q })).data || [];

export function StudentAccountPicker(props: Omit<PickerProps<AccountMatch>, 'search' | 'describe' | 'placeholder'> & { placeholder?: string }) {
  return <SearchPicker {...props} placeholder={props.placeholder || 'Name, email or admission number'} search={searchStudentAccounts} describe={accountLabel} />;
}

export function CoursePicker(props: Omit<PickerProps<CourseMatch>, 'search' | 'describe' | 'placeholder'> & { placeholder?: string }) {
  return <SearchPicker {...props} placeholder={props.placeholder || 'Course title or code'} search={searchCourses} describe={courseLabel} />;
}

/** Several students at once, shown as removable chips. */
export function StudentAccountChips({ label, picked, onChange }: { label: string; picked: AccountMatch[]; onChange: (next: AccountMatch[]) => void }) {
  return (
    <div className="space-y-2">
      <StudentAccountPicker
        label={label}
        multi
        onPick={(s) => s && !picked.some((p) => p._id === s._id) && onChange([...picked, s])}
      />
      {picked.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen students">
          {picked.map((s) => (
            <li key={s._id} className={`${ru.pill} gap-1`}>
              {accountLabel(s)}
              <button type="button" aria-label={`Remove ${accountLabel(s)}`} className="ml-1 text-slate-500 hover:text-slate-900" onClick={() => onChange(picked.filter((p) => p._id !== s._id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Several courses at once, shown as removable chips. */
export function CourseChips({ label, picked, onChange }: { label: string; picked: CourseMatch[]; onChange: (next: CourseMatch[]) => void }) {
  return (
    <div className="space-y-2">
      <CoursePicker label={label} multi onPick={(c) => c && !picked.some((p) => p._id === c._id) && onChange([...picked, c])} />
      {picked.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen courses">
          {picked.map((c) => (
            <li key={c._id} className={`${ru.pill} gap-1`}>
              {courseLabel(c)}
              <button type="button" aria-label={`Remove ${courseLabel(c)}`} className="ml-1 text-slate-500 hover:text-slate-900" onClick={() => onChange(picked.filter((p) => p._id !== c._id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
