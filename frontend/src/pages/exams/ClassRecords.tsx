import React, { useCallback, useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { studentName } from '../registrar/attendanceApi';
import { Assessment, ClassAssessments, HPC_LEVEL_LABEL, RESULT_LABEL, ReportCard, ResultRow, examsApi, fmtPct } from '../registrar/examsApi';
import { ReportCardView } from './ReportCardView';

type Draft = Required<Pick<Assessment, 'coScholastic' | 'holistic'>> & Record<'teacherRemarks' | 'strengths' | 'interests' | 'selfReflection' | 'heightCm' | 'weightKg', string>;

const toDraft = (a: Assessment | null): Draft => ({
  coScholastic: { ...(a?.coScholastic || {}) },
  holistic: { ...(a?.holistic || {}) },
  teacherRemarks: a?.teacherRemarks || '',
  strengths: a?.strengths || '',
  interests: a?.interests || '',
  selfReflection: a?.selfReflection || '',
  heightCm: a?.heightCm ? String(a.heightCm) : '',
  weightKg: a?.weightKg ? String(a.weightKg) : '',
});

/** Report card print view with a print button. */
export function ReportCardPanel({ studentId, academicYear, onClose }: { studentId: string; academicYear?: string; onClose: () => void }) {
  const [card, setCard] = useState<ReportCard | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    examsApi
      .reportCard(studentId, academicYear)
      .then((r) => setCard(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the report card')));
  }, [studentId, academicYear]);
  return (
    <section className={ru.card}>
      <div className={`${ru.cardHead} print:hidden`}>
        <button type="button" className={ru.btnGhost} onClick={onClose}>
          ← Back
        </button>
        <button type="button" className={ru.btnPrimary} onClick={() => window.print()} disabled={!card}>
          Print
        </button>
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {card ? <ReportCardView card={card} /> : !error && <p className="text-sm text-slate-500">Loading…</p>}
    </section>
  );
}

/**
 * A class's term records (co-scholastic grades and the holistic progress card) and its results.
 * For the class teacher and the Office.
 */
export function ClassRecords({ classId, terms }: { classId: string; terms: string[] }) {
  const [view, setView] = useState<'records' | 'results'>('records');
  const [term, setTerm] = useState(terms[0] || 'Term 1');
  const [data, setData] = useState<ClassAssessments | null>(null);
  const [results, setResults] = useState<ResultRow[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(toDraft(null));
  const [card, setCard] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    setError('');
    examsApi
      .classAssessments(classId, term)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load the class')));
  }, [classId, term]);
  useEffect(load, [load]);
  useEffect(() => {
    if (view !== 'results') return;
    examsApi
      .classResults(classId)
      .then((r) => setResults(r.data.rows))
      .catch((err) => setError(errorMessage(err, 'Could not load results')));
  }, [view, classId]);

  if (card) return <ReportCardPanel studentId={card} academicYear={data?.class.academicYear} onClose={() => setCard(null)} />;

  const save = async (studentId: string) => {
    if (!data) return;
    setError('');
    try {
      await examsApi.saveAssessment(studentId, { academicYear: data.class.academicYear, term, ...draft, heightCm: draft.heightCm === '' ? null : Number(draft.heightCm), weightKg: draft.weightKg === '' ? null : Number(draft.weightKg) });
      setNotice('Saved.');
      setEditing(null);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };

  const text = (k: 'teacherRemarks' | 'strengths' | 'interests' | 'selfReflection', label: string) => (
    <label className={ru.label}>
      {label}
      <textarea className={`${ru.input} min-h-[60px]`} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
    </label>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div role="tablist" className="flex gap-1">
          <button role="tab" aria-selected={view === 'records'} className={view === 'records' ? ru.tabActive : ru.tab} onClick={() => setView('records')}>
            Term records
          </button>
          <button role="tab" aria-selected={view === 'results'} className={view === 'results' ? ru.tabActive : ru.tab} onClick={() => setView('results')}>
            Results and report cards
          </button>
        </div>
        {view === 'records' && (
          <label className={ru.label}>
            Term
            <select className={ru.select} value={term} onChange={(e) => setTerm(e.target.value)}>
              {terms.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}

      {view === 'records' && data && (
        <div className="space-y-2">
          {data.rows.length === 0 && <p className="text-sm text-slate-500">No students in this class yet.</p>}
          {data.rows.map(({ student, record }) => (
            <div key={student._id} className={ru.cardMuted}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {student.rollNumber ? `${student.rollNumber}. ` : ''}
                    {studentName(student)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {record ? `${Object.keys(record.coScholastic || {}).length} of ${data.areas.length} areas graded · ${Object.keys(record.holistic || {}).length} of ${data.domains.length} domains` : 'Not filled in yet'}
                  </p>
                </div>
                {editing !== student._id && (
                  <button
                    type="button"
                    className={ru.btnSecondary}
                    onClick={() => {
                      setEditing(student._id);
                      setDraft(toDraft(record));
                      setNotice('');
                    }}
                  >
                    {record ? 'Edit' : 'Fill in'}
                  </button>
                )}
              </div>
              {editing === student._id && (
                <div className="mt-3 space-y-3">
                  <fieldset className="grid gap-2 sm:grid-cols-2">
                    <legend className="mb-1 text-sm font-semibold">Co-scholastic (A, B or C)</legend>
                    {data.areas.map((a) => (
                      <label key={a} className={ru.label}>
                        {a}
                        <select className={ru.select} value={draft.coScholastic[a] || ''} onChange={(e) => setDraft({ ...draft, coScholastic: { ...draft.coScholastic, [a]: e.target.value } })}>
                          <option value="">–</option>
                          <option>A</option>
                          <option>B</option>
                          <option>C</option>
                        </select>
                      </label>
                    ))}
                  </fieldset>
                  <fieldset className="grid gap-2 sm:grid-cols-2">
                    <legend className="mb-1 text-sm font-semibold">Holistic progress</legend>
                    {data.domains.map((d) => (
                      <label key={d} className={ru.label}>
                        {d}
                        <select className={ru.select} value={draft.holistic[d] || ''} onChange={(e) => setDraft({ ...draft, holistic: { ...draft.holistic, [d]: e.target.value } })}>
                          <option value="">–</option>
                          {data.levels.map((l) => (
                            <option key={l} value={l}>
                              {HPC_LEVEL_LABEL[l] || l}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </fieldset>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {text('teacherRemarks', 'Class teacher’s remarks')}
                    {text('strengths', 'Strengths')}
                    {text('interests', 'Interests')}
                    {text('selfReflection', 'Student’s own reflection')}
                    <label className={ru.label}>
                      Height (cm)
                      <input className={ru.input} inputMode="decimal" value={draft.heightCm} onChange={(e) => setDraft({ ...draft, heightCm: e.target.value })} />
                    </label>
                    <label className={ru.label}>
                      Weight (kg)
                      <input className={ru.input} inputMode="decimal" value={draft.weightKg} onChange={(e) => setDraft({ ...draft, weightKg: e.target.value })} />
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className={ru.btnPrimary} onClick={() => save(student._id)}>
                      Save {studentName(student)}
                    </button>
                    <button type="button" className={ru.btnGhost} onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {view === 'results' && results && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500">
                <th className="py-2">Student</th>
                <th>Overall</th>
                <th>Grade</th>
                <th>Result</th>
                <th>Attendance</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.student._id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1.5 font-medium">{studentName(r.student)}</td>
                  <td>{fmtPct(r.percent)}</td>
                  <td>{r.grade || '–'}</td>
                  <td>{r.result ? RESULT_LABEL[r.result] : '–'}</td>
                  <td>{fmtPct(r.attendance)}</td>
                  <td className="text-right">
                    <button type="button" className={ru.cardAction} onClick={() => setCard(r.student._id)}>
                      Report card
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default ClassRecords;
