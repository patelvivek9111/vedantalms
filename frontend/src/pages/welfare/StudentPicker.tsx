import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { errorMessage } from '../registrar/sisPeopleApi';
import { attendanceApi } from '../registrar/attendanceApi';
import { MiniStudent, PickerClass, studentName, welfareApi } from '../registrar/welfareApi';
import { useUi } from './welfareUi';

/** Class first, then that class's students. */
export function StudentPicker({ label = 'Student', onPick }: { label?: string; onPick: (s: MiniStudent) => void }) {
  const ui = useUi();
  const [classes, setClasses] = useState<PickerClass[]>([]);
  const [classId, setClassId] = useState('');
  const [roster, setRoster] = useState<MiniStudent[]>([]);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let rows: PickerClass[] = [];
        try {
          rows = (await welfareApi.pickerClasses()).data;
          if (!Array.isArray(rows)) throw new Error('Unexpected classes answer');
        } catch {
          // Fallback when the welfare classes route is not available yet.
          rows = (await attendanceApi.myClasses()).data.map((c) => ({ _id: c._id, label: c.label, academicYear: c.academicYear }));
        }
        if (cancelled) return;
        if (!Array.isArray(rows)) rows = [];
        setClasses(rows);
        if (rows.length === 1) setClassId(rows[0]._id);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err, 'Could not load classes'));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!classId) {
      setRoster([]);
      setOpen(false);
      return;
    }
    setLoading(true);
    setError('');
    setFilter('');
    setOpen(false);
    welfareApi
      .classStudents(classId)
      .then((r) => setRoster(r.data))
      .catch((err) => {
        setRoster([]);
        setError(errorMessage(err, 'Could not load students'));
      })
      .finally(() => setLoading(false));
  }, [classId]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (listRef.current && !listRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const shown = roster.filter((s) => {
    if (!filter.trim()) return true;
    const q = filter.trim().toLowerCase();
    return studentName(s).toLowerCase().includes(q) || String(s.admissionNumber || '').toLowerCase().includes(q) || String(s.rollNumber || '').toLowerCase().includes(q);
  });

  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={ui.label}>
          Class
          <select
            className={ui.select}
            aria-label="Class"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
          >
            <option value="">Select a class</option>
            {classes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div className={ui.label} ref={listRef}>
          {label}
          <button
            type="button"
            disabled={!classId || loading}
            aria-haspopup="listbox"
            aria-expanded={open}
            className={`${ui.select} mt-1 flex w-full items-center justify-between text-left disabled:cursor-not-allowed disabled:opacity-50`}
            onClick={() => classId && !loading && setOpen((v) => !v)}
          >
            <span className="opacity-80">
              {loading ? 'Loading…' : classId ? 'Choose a student' : 'Pick a class first'}
            </span>
            <ChevronDown className="h-[18px] w-[18px] shrink-0 opacity-60" aria-hidden />
          </button>
          {open && (
            <div className="relative z-20">
              <div
                role="listbox"
                aria-label="Students in class"
                className={`absolute left-0 right-0 mt-1 overflow-hidden ${ui.popover}`}
              >
                {roster.length > 8 && (
                  <div className={`${ui.popoverLine} p-2`}>
                    <input
                      autoFocus
                      className={`${ui.input} !mt-0`}
                      placeholder="Filter by name or roll…"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </div>
                )}
                <ul className="max-h-56 overflow-y-auto py-1">
                  {shown.length === 0 ? (
                    <li className={`${ui.meta} px-3.5 py-2.5`}>No students in this class.</li>
                  ) : (
                    shown.map((s) => (
                      <li key={s._id}>
                        <button
                          type="button"
                          role="option"
                          className={`flex w-full items-baseline justify-between gap-2 text-left ${ui.option}`}
                          onClick={() => {
                            onPick(s);
                            setOpen(false);
                            setFilter('');
                          }}
                        >
                          <span className="font-medium">{studentName(s)}</span>
                          <span className={`shrink-0 font-normal ${ui.meta}`}>
                            {s.rollNumber ? `Roll ${s.rollNumber}` : s.admissionNumber}
                          </span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
      {!classes.length && !error && <p className={ui.meta}>No classes available yet.</p>}
      {error && <p role="alert" className={ui.danger}>{error}</p>}
    </div>
  );
}
