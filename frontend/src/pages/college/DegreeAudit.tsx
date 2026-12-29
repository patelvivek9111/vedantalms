import React, { useCallback, useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { Audit, CATEGORY_LABEL, StudentResults, collegeApi } from '../registrar/collegeApi';

/** Results by semester with SGPA and CGPA. */
export function ResultsView({ studentId }: { studentId: string }) {
  const [data, setData] = useState<StudentResults | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    collegeApi
      .results(studentId)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load results')));
  }, [studentId]);
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-slate-500">Loading…</p>;
  if (!data.semesters.length) return <p className="text-sm text-slate-500">No results published yet.</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm">
        <strong>CGPA {data.cgpa ?? '–'}</strong> · {data.creditsEarned} credits earned
        {data.backlogs.length ? <span className="text-red-700"> · backlogs: {data.backlogs.join(', ')}</span> : null}
      </p>
      {data.semesters.map((s) => (
        <section key={s.semester} className={ru.cardMuted}>
          <h4 className="mb-1 text-sm font-semibold">
            Semester {s.semester} · SGPA {s.sgpa ?? '–'} · {s.credits} credits
          </h4>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500">
                <th className="py-1">Course</th>
                <th>Credits</th>
                <th>
                  <abbr title="Internal marks" className="no-underline">Int.</abbr>
                </th>
                <th>
                  <abbr title="External marks" className="no-underline">Ext.</abbr>
                </th>
                <th>Grade</th>
                <th className="hidden sm:table-cell">Exam</th>
              </tr>
            </thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={`${r.courseCode}-${r.attempt}`} className={r.isLatest ? '' : 'text-slate-400 line-through'}>
                  <td className="py-1">
                    {r.courseCode} {r.title}
                  </td>
                  <td>{r.credits}</td>
                  <td>{r.internal ?? '–'}</td>
                  <td>
                    {r.external ?? '–'}
                    {r.moderation ? ` (+${r.moderation})` : ''}
                  </td>
                  <td className={r.passed === false ? 'font-semibold text-red-700' : 'font-semibold'}>{r.grade || '–'}</td>
                  <td className="hidden text-xs sm:table-cell">{r.exam}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

/** Credits earned against the programme's needs, with a what-if for planned courses. */
export function DegreeAudit({ studentId }: { studentId: string }) {
  const [data, setData] = useState<Audit | null>(null);
  const [whatIf, setWhatIf] = useState<{ courseCode: string; grade: string }[]>([]);
  const [code, setCode] = useState('');
  const [grade, setGrade] = useState('A');
  const [error, setError] = useState('');

  const run = useCallback(
    (wi: { courseCode: string; grade: string }[]) => {
      setError('');
      collegeApi
        .audit(studentId, wi)
        .then((r) => setData(r.data))
        .catch((err) => setError(errorMessage(err, 'Could not run the audit')));
    },
    [studentId]
  );
  useEffect(() => run([]), [run]);

  const add = () => {
    if (!code.trim()) return;
    const next = [...whatIf.filter((w) => w.courseCode !== code.trim().toUpperCase()), { courseCode: code.trim().toUpperCase(), grade }];
    setWhatIf(next);
    setCode('');
    run(next);
  };

  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-3">
      {error && <p className={ru.alertError}>{error}</p>}
      <p className="text-sm">
        <strong>{data.totalEarned}</strong>
        {data.programTotal ? ` of ${data.programTotal}` : ''} credits · CGPA {data.cgpa ?? '–'}
        {data.whatIfCgpa !== null && <span className="text-sky-700"> · with your plan: CGPA {data.whatIfCgpa}</span>}
        {data.complete && <span className="ml-2 font-semibold text-emerald-700">All requirements met</span>}
      </p>
      <table className="w-full text-sm" aria-label="Requirements">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500">
            <th className="py-1">Course type</th>
            <th>Needed</th>
            <th>Earned</th>
            <th>Still to earn</th>
          </tr>
        </thead>
        <tbody>
          {data.requirements.map((r) => (
            <tr key={r.category} className="border-t border-slate-100 dark:border-slate-800">
              <td className="py-1">{CATEGORY_LABEL[r.category] || r.category}</td>
              <td>{r.required}</td>
              <td>{r.earned}</td>
              <td className={r.remaining ? 'text-amber-700' : 'text-emerald-700'}>{r.remaining || 'Done'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.exits.length > 0 && (
        <p className="text-sm">
          Exit options:{' '}
          {data.exits.map((e) => (
            <span key={e.award} className={`mr-2 ${e.reached ? 'font-semibold text-emerald-700' : 'text-slate-500'}`}>
              {e.award} ({e.credits} credits){e.reached ? ' ✓' : ''}
            </span>
          ))}
        </p>
      )}
      {data.backlogs.length > 0 && <p className="text-sm text-red-700">Backlogs: {data.backlogs.map((b) => b.courseCode).join(', ')}</p>}
      <fieldset className={ru.cardMuted}>
        <legend className="text-sm font-semibold">What if I take…</legend>
        <div className="flex flex-wrap items-end gap-2">
          <label className={ru.label}>
            Course code
            <input className={ru.input} value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <label className={ru.label}>
            Expected grade
            <select className={ru.select} value={grade} onChange={(e) => setGrade(e.target.value)}>
              {['O', 'A+', 'A', 'B+', 'B', 'C', 'P'].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
          <button type="button" className={ru.btnSecondary} onClick={add}>
            Add to plan
          </button>
          {whatIf.length > 0 && (
            <button type="button" className={ru.btnGhost} onClick={() => { setWhatIf([]); run([]); }}>
              Clear plan
            </button>
          )}
        </div>
        {whatIf.length > 0 && <p className="mt-2 text-xs text-slate-600">Plan: {whatIf.map((w) => `${w.courseCode} (${w.grade})`).join(', ')}</p>}
      </fieldset>
    </div>
  );
}

export default DegreeAudit;
