import React from 'react';
import { studentName } from '../registrar/attendanceApi';
import { HPC_LEVEL_LABEL, RESULT_LABEL, ReportCard, fmtDate, fmtPct } from '../registrar/examsApi';

const cell = 'border border-slate-300 px-2 py-1 text-center dark:border-slate-600';
const head = `${cell} bg-slate-100 font-semibold dark:bg-slate-800`;

/**
 * A printable report card. One layout serves the three formats:
 * CBSE (marks and grades per term), state board (marks with division) and
 * the NEP holistic progress card (levels per domain, strengths, reflections).
 */
export function ReportCardView({ card }: { card: ReportCard }) {
  const s = card.student;
  const latest = card.assessments[card.assessments.length - 1];
  const hpc = card.format === 'hpc';
  const state = card.format === 'state';
  const title = hpc ? 'Holistic Progress Card' : state ? 'Progress Report' : 'Report Card';

  return (
    <article className="report-card mx-auto max-w-4xl space-y-4 bg-white p-6 text-sm text-slate-900 print:p-0 dark:bg-slate-900 dark:text-slate-100" aria-label="Report card">
      <header className="border-b-2 border-slate-800 pb-3 text-center dark:border-slate-300">
        <h2 className="text-xl font-bold uppercase tracking-wide">{card.school}</h2>
        <p className="text-base font-semibold">
          {title} · {card.academicYear}
        </p>
      </header>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
        <div><dt className="inline font-semibold">Name: </dt><dd className="inline">{studentName(s)}</dd></div>
        <div><dt className="inline font-semibold">Class: </dt><dd className="inline">{s.classLevel}{s.section ? `-${s.section}` : ''}</dd></div>
        <div><dt className="inline font-semibold">Roll no.: </dt><dd className="inline">{s.rollNumber || '–'}</dd></div>
        <div><dt className="inline font-semibold">Admission no.: </dt><dd className="inline">{s.admissionNumber}</dd></div>
        {s.dateOfBirth && <div><dt className="inline font-semibold">Date of birth: </dt><dd className="inline">{fmtDate(s.dateOfBirth)}</dd></div>}
        <div><dt className="inline font-semibold">Attendance: </dt><dd className="inline">{fmtPct(card.attendance?.percent)}{card.attendance?.daysCounted ? ` of ${card.attendance.daysCounted} days` : ''}</dd></div>
      </dl>

      <section>
        <h3 className="mb-1 font-semibold">{hpc ? 'Part A: Learning outcomes' : 'Scholastic areas'}</h3>
        {card.rows.length === 0 ? (
          <p className="text-slate-500">No results have been published yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={head} rowSpan={2}>Subject</th>
                  {card.terms.map((t) => {
                    const n = card.exams.filter((e) => e.term === t).length;
                    return <th key={t} className={head} colSpan={n + (state ? 1 : 2)}>{t}</th>;
                  })}
                  <th className={head} colSpan={state ? 2 : 1}>Overall</th>
                </tr>
                <tr>
                  {card.terms.map((t) => (
                    <React.Fragment key={t}>
                      {card.exams.filter((e) => e.term === t).map((e) => (
                        <th key={e._id} className={head}>{e.name} ({e.components.reduce((a, c) => a + c.maxMarks, 0)})</th>
                      ))}
                      <th className={head}>%</th>
                      {!state && <th className={head}>Grade</th>}
                    </React.Fragment>
                  ))}
                  {state ? (<><th className={head}>%</th><th className={head}>Result</th></>) : <th className={head}>Grade</th>}
                </tr>
              </thead>
              <tbody>
                {card.rows.map((r) => (
                  <tr key={r.subject}>
                    <td className={`${cell} text-left font-medium`}>{r.subject}</td>
                    {r.terms.map((t) => (
                      <React.Fragment key={t.term}>
                        {t.cells.map((c) => <td key={c.examId} className={cell}>{c.absent ? 'AB' : c.total ?? '–'}</td>)}
                        <td className={cell}>{t.percent ?? '–'}</td>
                        {!state && <td className={cell}>{t.grade || '–'}</td>}
                      </React.Fragment>
                    ))}
                    {state ? (
                      <><td className={cell}>{r.percent ?? '–'}</td><td className={cell}>{r.passed === null ? '–' : r.passed ? 'Pass' : 'Fail'}</td></>
                    ) : (
                      <td className={`${cell} font-semibold`}>{r.grade || '–'}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {card.overall.percent !== null && (
        <p className="flex flex-wrap gap-x-6 gap-y-1">
          <span><strong>Overall:</strong> {card.overall.percent}%{!state && card.overall.grade ? ` (${card.overall.grade})` : ''}</span>
          {state && card.overall.division && <span><strong>Division:</strong> {card.overall.division}</span>}
          {card.overall.rank && <span><strong>Rank:</strong> {card.overall.rank}</span>}
          {card.overall.result && <span><strong>Result:</strong> {RESULT_LABEL[card.overall.result]}</span>}
        </p>
      )}

      {hpc && latest && Object.keys(latest.holistic || {}).length > 0 && (
        <section>
          <h3 className="mb-1 font-semibold">Part B: Holistic development ({latest.term})</h3>
          <table className="w-full border-collapse">
            <thead><tr><th className={`${head} text-left`}>Domain</th>{Object.keys(HPC_LEVEL_LABEL).map((l) => <th key={l} className={head}>{HPC_LEVEL_LABEL[l]}</th>)}</tr></thead>
            <tbody>
              {card.domains.map((d) => (
                <tr key={d}>
                  <td className={`${cell} text-left`}>{d}</td>
                  {Object.keys(HPC_LEVEL_LABEL).map((l) => <td key={l} className={cell}>{latest.holistic[d] === l ? '●' : ''}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {card.assessments.some((a) => Object.keys(a.coScholastic || {}).length) && (
        <section>
          <h3 className="mb-1 font-semibold">Co-scholastic areas (A–C)</h3>
          <table className="w-full border-collapse">
            <thead><tr><th className={`${head} text-left`}>Area</th>{card.assessments.map((a) => <th key={a.term} className={head}>{a.term}</th>)}</tr></thead>
            <tbody>
              {card.areas.map((area) => (
                <tr key={area}>
                  <td className={`${cell} text-left`}>{area}</td>
                  {card.assessments.map((a) => <td key={a.term} className={cell}>{a.coScholastic?.[area] || '–'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {latest && (
        <section className="space-y-1">
          {hpc && latest.strengths && <p><strong>Strengths:</strong> {latest.strengths}</p>}
          {hpc && latest.interests && <p><strong>Interests:</strong> {latest.interests}</p>}
          {hpc && latest.selfReflection && <p><strong>In my own words:</strong> {latest.selfReflection}</p>}
          {(latest.heightCm || latest.weightKg) && <p><strong>Height / weight:</strong> {latest.heightCm ? `${latest.heightCm} cm` : '–'} / {latest.weightKg ? `${latest.weightKg} kg` : '–'}</p>}
          {latest.teacherRemarks && <p><strong>Class teacher’s remarks:</strong> {latest.teacherRemarks}</p>}
        </section>
      )}

      {card.promotion && (
        <p className="font-semibold">
          {RESULT_LABEL[card.promotion.result] || card.promotion.result}
          {card.promotion.toClass && card.promotion.result !== 'detained' ? ` to class ${card.promotion.toClass}` : ''}
        </p>
      )}

      {!hpc && card.scale?.length > 0 && (
        <p className="text-xs text-slate-500">
          Grades: {card.scale.map((g) => `${g.grade} ${g.min}+`).join(' · ')}. Pass mark {card.passPercent}%.
        </p>
      )}

      <footer className="grid grid-cols-3 gap-6 pt-10 text-center text-xs">
        <div className="border-t border-slate-400 pt-1">Class teacher</div>
        <div className="border-t border-slate-400 pt-1">Parent</div>
        <div className="border-t border-slate-400 pt-1">Principal{card.principalName ? ` (${card.principalName})` : ''}</div>
      </footer>
    </article>
  );
}

export default ReportCardView;
