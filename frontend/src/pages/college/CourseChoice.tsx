import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { CATEGORY_LABEL, ChangeResult, RegistrationView, collegeApi, shortDate } from '../registrar/collegeApi';

/** A student's course choice for one term. The office sees an override box for going past a rule. */
export function CourseChoice({ studentId, termId, office = false }: { studentId: string; termId: string; office?: boolean }) {
  const [view, setView] = useState<RegistrationView | null>(null);
  const [override, setOverride] = useState('');
  const [problems, setProblems] = useState<ChangeResult['problems']>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    collegeApi
      .registration(studentId, termId)
      .then((r) => setView(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load course choice')));
  }, [studentId, termId]);
  useEffect(load, [load]);

  const mine = useMemo(() => new Set((view?.registration?.courses || []).filter((c) => c.status === 'registered').map((c) => c.courseCode)), [view]);
  if (!view) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-slate-500">Loading…</p>;

  const change = async (body: { add?: string[]; drop?: string[] }) => {
    setError('');
    setNotice('');
    setProblems([]);
    try {
      const r = await collegeApi.change(studentId, termId, { ...body, override: office && override ? override : undefined });
      setProblems(r.data.problems);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not change the courses'));
    }
  };
  const submit = async () => {
    setError('');
    try {
      await collegeApi.submit(studentId, termId);
      setNotice('Sent for approval.');
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not send for approval'));
    }
  };

  const status = view.registration?.status || 'draft';
  const locked = status === 'approved' && !office;
  const poolOf = (code: string) => view.pools.find((p) => p.courseCodes.includes(code));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className={ru.pill}>{view.term.name}</span>
        <span>Semester {view.student.semester || '–'}</span>
        <span>
          {view.window.open ? 'Add/drop open' : 'Add/drop closed'}
          {view.window.closes ? ` (until ${shortDate(view.window.closes)})` : ''}
        </span>
        <span className="font-semibold">
          {view.credits} credits{view.limits.max ? ` (allowed ${view.limits.min}–${view.limits.max})` : ''}
        </span>
        <span className={status === 'approved' ? ru.pillOk : ru.pill}>{status === 'draft' ? 'Not sent yet' : status === 'submitted' ? 'Waiting for approval' : 'Approved'}</span>
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {problems.map((p) => (
        <p key={p.courseCode} className={ru.alertError}>
          {p.message}
        </p>
      ))}
      {office && (
        <label className={`${ru.label} max-w-md`}>
          Reason to go past a rule (office only)
          <input className={ru.input} value={override} onChange={(e) => setOverride(e.target.value)} placeholder="e.g. HoD approved late change" />
        </label>
      )}
      {view.pools.length > 0 && (
        <ul className="text-sm text-slate-600">
          {view.pools.map((p) => (
            <li key={p.name}>
              {p.name}: choose {p.minPick === p.maxPick ? p.minPick : `${p.minPick}–${p.maxPick}`} ({p.picked} chosen)
            </li>
          ))}
        </ul>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-500">
            <th className="py-2">Course</th>
            <th className="hidden sm:table-cell">Type</th>
            <th className="hidden sm:table-cell">Credits</th>
            <th className="hidden sm:table-cell">Needs</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {view.courses.map((c) => {
            const on = mine.has(c.courseCode);
            const must = view.compulsory.includes(c.courseCode);
            return (
              <tr key={c._id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1.5">
                  <span className="font-medium">{c.courseCode}</span> {c.title}
                  {must && <span className="ml-1 text-xs text-sky-700">compulsory</span>}
                  {poolOf(c.courseCode) && <span className="ml-1 text-xs text-slate-500">{poolOf(c.courseCode)?.name}</span>}
                  <span className="block text-xs text-slate-500 sm:hidden">
                    {[CATEGORY_LABEL[c.category], `${c.credits} credits`, c.prerequisites.length > 0 && `after ${c.prerequisites.map((p) => p.courseCode).join(', ')}`].filter(Boolean).join(' · ')}
                  </span>
                </td>
                <td className="hidden sm:table-cell">{CATEGORY_LABEL[c.category] || '–'}</td>
                <td className="hidden sm:table-cell">{c.credits}</td>
                <td className="hidden text-xs text-slate-500 sm:table-cell">{c.prerequisites.map((p) => p.courseCode + (p.minGrade ? ` (${p.minGrade}+)` : '')).join(', ')}</td>
                <td className="py-1.5 pl-2 text-right">
                  {!locked &&
                    (on ? (
                      <button type="button" className={ru.btnGhost} onClick={() => change({ drop: [c.courseCode] })}>
                        Drop {c.courseCode}
                      </button>
                    ) : (
                      <button type="button" className={ru.btnSecondary} onClick={() => change({ add: [c.courseCode] })}>
                        Add {c.courseCode}
                      </button>
                    ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {status === 'draft' && mine.size > 0 && (
        <button type="button" className={ru.btnPrimary} onClick={submit}>
          Send for approval
        </button>
      )}
    </div>
  );
}

export default CourseChoice;
