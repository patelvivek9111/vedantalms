import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ru } from './registrarUi';
import { Program, collegeApi } from './collegeApi';
import { StudentDetail, errorMessage, sisPeople } from './sisPeopleApi';
import { useRegistrarMode } from './useRegistrarMode';

export const semesterNumbers = (p?: { semesters: number }) => Array.from({ length: p?.semesters || 8 }, (_, i) => i + 1);

/** A college student's programme and current semester. Course choice, exam forms and results all depend on it. */
export function StudentCollegeCard({ detail, recordId, onChanged }: { detail: StudentDetail; recordId: string; onChanged: () => void }) {
  const { modules } = useRegistrarMode();
  const s = detail.student;
  const saved = {
    programId: String(s.programId || ''),
    semester: String(s.college?.semester || ''),
    batch: s.college?.batch || '',
    number: s.college?.universityEnrollmentNumber || '',
  };
  const savedKey = JSON.stringify(saved);
  const [form, setForm] = useState(saved);
  const [programs, setPrograms] = useState<Program[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const show = modules.includes('college') || Boolean(s.college?.semester);

  useEffect(() => setForm(JSON.parse(savedKey)), [savedKey]);
  useEffect(() => {
    if (!show) return;
    collegeApi
      .programs()
      .then((r) => setPrograms(r.data.filter((p) => p.level !== 'school')))
      .catch((err) => setError(errorMessage(err, 'Could not load programmes')));
  }, [show]);

  if (!show) return null;
  const program = programs?.find((p) => p._id === form.programId);
  const set = (patch: Partial<typeof form>) => {
    setNotice('');
    setForm((f) => ({ ...f, ...patch }));
  };
  const placed = Boolean(saved.programId && saved.semester);

  return (
    <section className={ru.card} aria-labelledby="student-college">
      <div className={ru.cardHead}>
        <h3 id="student-college" className={ru.cardTitle}>
          Programme and semester
        </h3>
        <span className={placed ? ru.pillOk : ru.pillWarn}>{placed ? `Semester ${saved.semester}` : 'Not set yet'}</span>
      </div>
      {error && <p className={`${ru.alertError} mb-3`}>{error}</p>}
      {notice && (
        <p className={`${ru.alertOk} mb-3`} role="status">
          {notice}
        </p>
      )}
      {programs && !programs.length ? (
        <p className={ru.muted}>
          No programmes are set up yet.{' '}
          <Link className={ru.link} to="/registrar/programs">
            Add one under Programs
          </Link>
        </p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            setNotice('');
            try {
              await sisPeople.update(recordId, {
                programId: form.programId || null,
                college: { semester: Number(form.semester) || 0, batch: form.batch.trim(), universityEnrollmentNumber: form.number.trim() },
              });
              setNotice('Programme and semester saved.');
              onChanged();
            } catch (err) {
              setError(errorMessage(err, 'Could not save'));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className={ru.label}>
              Programme
              <select
                className={ru.select}
                value={form.programId}
                onChange={(e) => {
                  const next = programs?.find((p) => p._id === e.target.value);
                  // A new programme starts at semester 1; a semester it does not have would be refused.
                  const keep = Number(form.semester) >= 1 && Number(form.semester) <= (next?.semesters || 0);
                  set({ programId: e.target.value, semester: !next ? '' : keep ? form.semester : '1' });
                }}
              >
                <option value="">Not in a programme</option>
                {form.programId && programs && !program && <option value={form.programId}>A programme no longer in use</option>}
                {(programs || []).map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.code} {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={ru.label}>
              Semester
              <select className={ru.select} value={form.semester} disabled={!form.programId} required={Boolean(form.programId)} onChange={(e) => set({ semester: e.target.value })}>
                <option value="">Choose…</option>
                {semesterNumbers(program).map((n) => (
                  <option key={n} value={n}>
                    Semester {n}
                  </option>
                ))}
              </select>
            </label>
            <label className={ru.label}>
              Batch (joining year)
              <input className={ru.input} maxLength={20} value={form.batch} onChange={(e) => set({ batch: e.target.value })} placeholder="2026" />
            </label>
            <label className={ru.label}>
              University enrolment number
              <input className={ru.input} maxLength={40} value={form.number} onChange={(e) => set({ number: e.target.value })} />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className={ru.muted}>
              At the end of a term, move everyone together in{' '}
              <Link className={ru.link} to="/registrar/semester-end">
                Semester end
              </Link>
              .
            </p>
            <button type="submit" className={ru.btnPrimary} disabled={busy || JSON.stringify(form) === savedKey}>
              {busy ? 'Saving…' : 'Save programme'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export default StudentCollegeCard;
