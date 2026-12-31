import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from './registrarUi';
import { useTab } from './useTab';
import { downloadCsv } from './registrarApi';
import { errorMessage, sisPeople, StudentRecord } from './sisPeopleApi';
import { toCsv } from './govtApi';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  Course,
  ExamForm,
  ExamResults,
  HallTicket,
  Program,
  SeatingSlot,
  Structure,
  Term,
  UNI_NEXT,
  UNI_STATUS_LABEL,
  UniExam,
  collegeApi,
  rupees,
  shortDate,
} from './collegeApi';
import { CourseChoice } from '../college/CourseChoice';
import { CollegeMarkSheet } from '../college/CollegeMarkSheet';
import { HallTicketView } from '../college/HallTicketView';
import { DegreeAudit, ResultsView } from '../college/DegreeAudit';
import { words } from '../../utils/plainText';

type Tab = 'courses' | 'structure' | 'choice' | 'exams';

/** The college office desk: catalog, programme structures, course choice and university exams. */
export function RegistrarCollege() {
  const [tab, setTab] = useTab<Tab>(['courses', 'structure', 'choice', 'exams'], 'courses');
  const [terms, setTerms] = useState<Term[]>([]);
  useEffect(() => {
    collegeApi
      .terms()
      .then((r) => setTerms(r.data))
      .catch(() => setTerms([]));
  }, []);
  return (
    <div className={ru.page}>
      <div>
        <h2 className={ru.title}>College academics</h2>
        <p className={ru.subtitle}>NEP and CBCS courses, programme rules, course choice, university exams, results and credit files.</p>
      </div>
      <div role="tablist" className="flex flex-wrap gap-1">
        {(
          [
            ['courses', 'Courses'],
            ['structure', 'Programme rules'],
            ['choice', 'Course choice'],
            ['exams', 'University exams'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'courses' && <CoursesTab />}
      {tab === 'structure' && <StructureTab />}
      {tab === 'choice' && <ChoiceTab terms={terms} />}
      {tab === 'exams' && <ExamsTab terms={terms} />}
    </div>
  );
}

// ——— Courses ———

type CourseForm = { _id?: string; courseCode: string; title: string; credits: string; category: string; semester: string; L: string; T: string; P: string; internalMax: string; externalMax: string; prereqs: string };
const blankCourse = (): CourseForm => ({ courseCode: '', title: '', credits: '4', category: 'major', semester: '1', L: '3', T: '1', P: '0', internalMax: '30', externalMax: '70', prereqs: '' });

function CoursesTab() {
  const [list, setList] = useState<Course[]>([]);
  const [category, setCategory] = useState('');
  const [form, setForm] = useState<CourseForm | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    collegeApi
      .catalog({ category: category || undefined })
      .then((r) => setList(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load courses')));
  }, [category]);
  useEffect(load, [load]);

  const save = async () => {
    if (!form) return;
    setError('');
    const body = {
      courseCode: form.courseCode,
      title: form.title,
      credits: Number(form.credits),
      category: form.category,
      semester: Number(form.semester) || 0,
      ltp: { lecture: Number(form.L) || 0, tutorial: Number(form.T) || 0, practical: Number(form.P) || 0 },
      internalMax: Number(form.internalMax),
      externalMax: Number(form.externalMax),
      prerequisites: form.prereqs
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => {
          const [courseCode, minGrade = ''] = p.split(':').map((x) => x.trim());
          return { courseCode: courseCode.toUpperCase(), minGrade };
        }),
    };
    try {
      if (form._id) await collegeApi.updateCourse(form._id, body);
      else await collegeApi.createCourse(body);
      setForm(null);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the course'));
    }
  };
  const field = (k: keyof CourseForm, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    form && (
      <label className={ru.label}>
        {label}
        <input className={ru.input} value={form[k] || ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...extra} />
      </label>
    );

  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {form ? (
        <div className="space-y-3" aria-label="Course form">
          <div className="grid gap-3 sm:grid-cols-4">
            {field('courseCode', 'Code', { disabled: Boolean(form._id) })}
            {field('title', 'Title')}
            {field('credits', 'Credits', { inputMode: 'decimal' })}
            <label className={ru.label}>
              Type
              <select className={ru.select} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            {field('semester', 'Semester (0 = any)', { inputMode: 'numeric' })}
            {field('L', 'Lecture hours')}
            {field('T', 'Tutorial hours')}
            {field('P', 'Practical hours')}
            {field('internalMax', 'Internal out of')}
            {field('externalMax', 'External out of')}
            {field('prereqs', 'Needs (CODE or CODE:grade, comma separated)')}
          </div>
          <div className="flex gap-2">
            <button type="button" className={ru.btnPrimary} onClick={save}>
              Save course
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className={ru.label}>
              Type
              <select className={ru.select} value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">All</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={ru.btnPrimary} onClick={() => setForm(blankCourse())}>
              New course
            </button>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-gray-500">
                <th className="py-2">Code</th>
                <th>Title</th>
                <th>Type</th>
                <th>Sem</th>
                <th>Credits</th>
                <th>L-T-P</th>
                <th>Needs</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c._id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="py-1.5 font-medium">{c.courseCode}</td>
                  <td>{c.title}</td>
                  <td>{CATEGORY_LABEL[c.category] || '–'}</td>
                  <td>{c.semester || 'Any'}</td>
                  <td>{c.credits}</td>
                  <td>{c.ltp ? `${c.ltp.lecture}-${c.ltp.tutorial}-${c.ltp.practical}` : ''}</td>
                  <td className="text-xs">{(c.prerequisites || []).map((p) => p.courseCode + (p.minGrade ? `:${p.minGrade}` : '')).join(', ')}</td>
                  <td className="text-right">
                    <button
                      type="button"
                      className={ru.cardAction}
                      onClick={() =>
                        setForm({
                          _id: c._id,
                          courseCode: c.courseCode,
                          title: c.title,
                          credits: String(c.credits),
                          category: c.category || 'other',
                          semester: String(c.semester || 0),
                          L: String(c.ltp?.lecture ?? 0),
                          T: String(c.ltp?.tutorial ?? 0),
                          P: String(c.ltp?.practical ?? 0),
                          internalMax: String(c.internalMax ?? 30),
                          externalMax: String(c.externalMax ?? 70),
                          prereqs: (c.prerequisites || []).map((p) => p.courseCode + (p.minGrade ? `:${p.minGrade}` : '')).join(', '),
                        })
                      }
                    >
                      Edit {c.courseCode}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

// ——— Programme rules ———

function StructureTab() {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [programId, setProgramId] = useState('');
  const [s, setS] = useState<Structure | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    collegeApi
      .programs()
      .then((r) => {
        setPrograms(r.data);
        setProgramId(r.data[0]?._id || '');
      })
      .catch((err) => setError(errorMessage(err, 'Could not load programmes')));
  }, []);
  useEffect(() => {
    if (!programId) return;
    setS(null);
    collegeApi
      .structure(programId)
      .then((r) => setS(r.data.structure))
      .catch((err) => setError(errorMessage(err, 'Could not load the programme rules')));
  }, [programId]);

  if (!programs.length) return <p className="text-sm text-gray-500">No programmes yet. Add them under Programs first.</p>;
  const num = (k: keyof Structure, label: string) =>
    s && (
      <label className={ru.label}>
        {label}
        <input className={ru.input} inputMode="numeric" value={String(s[k] ?? '')} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) || 0 })} />
      </label>
    );
  const save = async () => {
    if (!s) return;
    setError('');
    setNotice('');
    try {
      await collegeApi.saveStructure(programId, s);
      setNotice('Programme rules saved.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save'));
    }
  };

  return (
    <section className={`${ru.card} space-y-4`} aria-label="Programme rules">
      <label className={`${ru.label} max-w-sm`}>
        Programme
        <select className={ru.select} value={programId} onChange={(e) => setProgramId(e.target.value)}>
          {programs.map((p) => (
            <option key={p._id} value={p._id}>
              {p.code} {p.name}
            </option>
          ))}
        </select>
      </label>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {s && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className={ru.label}>
              Framework
              <select className={ru.select} value={s.framework} onChange={(e) => setS({ ...s, framework: e.target.value as Structure['framework'] })}>
                <option value="nep">NEP 2020 (UGC CCFUP)</option>
                <option value="cbcs">CBCS</option>
                <option value="other">Other</option>
              </select>
            </label>
            {num('semesters', 'Semesters')}
            {num('minCreditsPerSemester', 'Fewest credits a semester')}
            {num('maxCreditsPerSemester', 'Most credits a semester')}
            <label className={ru.label}>
              Failed courses allowed when moving up
              <input
                className={ru.input}
                inputMode="numeric"
                placeholder="Any number"
                value={s.maxBacklogsToMoveUp ?? ''}
                onChange={(e) => {
                  const n = e.target.value.replace(/\D/g, '');
                  setS({ ...s, maxBacklogsToMoveUp: n === '' ? null : Number(n) });
                }}
              />
            </label>
            {num('passInternalPercent', 'Pass mark internal %')}
            {num('passExternalPercent', 'Pass mark external %')}
            {num('passTotalPercent', 'Pass mark total %')}
            <label className={ru.label}>
              Highest grade on a re-exam
              <input className={ru.input} value={s.reexamGradeCap} onChange={(e) => setS({ ...s, reexamGradeCap: e.target.value })} placeholder="No cap" />
            </label>
          </div>
          <fieldset>
            <legend className="text-sm font-semibold">Credits needed by course type</legend>
            {s.requirements.map((r, i) => (
              <div key={i} className="mt-2 flex items-end gap-2">
                <select aria-label={`Type ${i + 1}`} className={ru.select} value={r.category} onChange={(e) => setS({ ...s, requirements: s.requirements.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)) })}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABEL[c]}
                    </option>
                  ))}
                </select>
                <input aria-label={`Credits ${i + 1}`} className={ru.input} inputMode="numeric" value={r.minCredits} onChange={(e) => setS({ ...s, requirements: s.requirements.map((x, j) => (j === i ? { ...x, minCredits: Number(e.target.value) || 0 } : x)) })} />
                <button type="button" className={ru.btnGhost} onClick={() => setS({ ...s, requirements: s.requirements.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className={`${ru.btnGhost} mt-2`} onClick={() => setS({ ...s, requirements: [...s.requirements, { category: 'major', minCredits: 0 }] })}>
              + Add requirement
            </button>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-semibold">Elective pools</legend>
            {s.pools.map((p, i) => {
              const upd = (patch: Partial<typeof p>) => setS({ ...s, pools: s.pools.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div key={i} className="mt-2 grid items-end gap-2 sm:grid-cols-6">
                  <label className={ru.label}>
                    Pool name
                    <input className={ru.input} value={p.name} onChange={(e) => upd({ name: e.target.value })} />
                  </label>
                  <label className={ru.label}>
                    Semester
                    <input className={ru.input} inputMode="numeric" value={p.semester} onChange={(e) => upd({ semester: Number(e.target.value) || 0 })} />
                  </label>
                  <label className={`${ru.label} sm:col-span-2`}>
                    Courses (comma separated)
                    <input className={ru.input} value={p.courseCodes.join(', ')} onChange={(e) => upd({ courseCodes: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
                  </label>
                  <label className={ru.label}>
                    Pick from
                    <input className={ru.input} inputMode="numeric" value={p.minPick} onChange={(e) => upd({ minPick: Number(e.target.value) || 0 })} />
                  </label>
                  <label className={ru.label}>
                    Pick up to
                    <input className={ru.input} inputMode="numeric" value={p.maxPick} onChange={(e) => upd({ maxPick: Number(e.target.value) || 0 })} />
                  </label>
                </div>
              );
            })}
            <button type="button" className={`${ru.btnGhost} mt-2`} onClick={() => setS({ ...s, pools: [...s.pools, { name: '', semester: 1, category: '', courseCodes: [], minPick: 1, maxPick: 1 }] })}>
              + Add pool
            </button>
          </fieldset>
          <label className={ru.label}>
            Compulsory courses (semester:CODE, comma separated)
            <input
              className={ru.input}
              value={s.compulsory.map((c) => `${c.semester}:${c.courseCode}`).join(', ')}
              onChange={(e) =>
                setS({
                  ...s,
                  compulsory: e.target.value
                    .split(',')
                    .map((x) => x.trim())
                    .filter((x) => x.includes(':'))
                    .map((x) => {
                      const [sem, code] = x.split(':');
                      return { semester: Number(sem) || 0, courseCode: code.trim().toUpperCase() };
                    }),
                })
              }
            />
          </label>
          <p className="text-sm text-gray-600">Exits: {s.exits.map((e) => `${e.award} after ${e.credits} credits`).join(' · ')}</p>
          <button type="button" className={ru.btnPrimary} onClick={save}>
            Save programme rules
          </button>
        </>
      )}
    </section>
  );
}

// ——— Course choice ———

const GAP_TEXT = { no_login: 'the student has no login', no_section: 'no section with a course this term', full: 'every section is full', removed: 'taken off by staff' };

function ChoiceTab({ terms }: { terms: Term[] }) {
  const [termId, setTermId] = useState('');
  const [data, setData] = useState<Awaited<ReturnType<typeof collegeApi.termRegistrations>>['data'] | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<StudentRecord[]>([]);
  const [student, setStudent] = useState<StudentRecord | null>(null);
  const [view, setView] = useState<'choice' | 'results' | 'audit'>('choice');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!termId && terms[0]) setTermId(terms[0]._id);
  }, [terms, termId]);
  const load = useCallback(() => {
    if (!termId) return;
    collegeApi
      .termRegistrations(termId)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load registrations')));
  }, [termId]);
  useEffect(load, [load]);

  if (!terms.length) return <p className="text-sm text-gray-500">Add a term (with its add/drop dates) under Terms first.</p>;
  return (
    <div className="space-y-4">
      <label className={`${ru.label} max-w-xs`}>
        Term
        <select className={ru.select} value={termId} onChange={(e) => setTermId(e.target.value)}>
          {terms.map((t) => (
            <option key={t._id} value={t._id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {error && <p className={ru.alertError}>{error}</p>}
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>A student</h3>
        {student ? (
          <div className="mt-2 space-y-3">
            <p className="text-sm">
              <strong>{[student.firstName, student.lastName].filter(Boolean).join(' ')}</strong> ({student.admissionNumber}){' '}
              <button type="button" className={ru.cardAction} onClick={() => setStudent(null)}>
                change
              </button>
            </p>
            <div role="tablist" className="flex gap-1">
              {(
                [
                  ['choice', 'Courses'],
                  ['results', 'Results'],
                  ['audit', 'Degree audit'],
                ] as ['choice' | 'results' | 'audit', string][]
              ).map(([id, label]) => (
                <button key={id} role="tab" aria-selected={view === id} className={view === id ? ru.tabActive : ru.tab} onClick={() => setView(id)}>
                  {label}
                </button>
              ))}
            </div>
            {view === 'choice' && <CourseChoice key={`${student._id}-${termId}`} studentId={student._id} termId={termId} office />}
            {view === 'results' && <ResultsView studentId={student._id} />}
            {view === 'audit' && <DegreeAudit studentId={student._id} />}
          </div>
        ) : (
          <form
            className="mt-2 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                setFound((await sisPeople.list({ search: query, limit: 10 })).data);
              } catch (err) {
                setError(errorMessage(err, 'Could not search'));
              }
            }}
          >
            <input aria-label="Find a student" className={ru.input} placeholder="Name or admission number" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button type="submit" className={ru.btnSecondary}>
              Find
            </button>
          </form>
        )}
        {!student && (
          <ul className="mt-2 text-sm">
            {found.map((s) => (
              <li key={s._id}>
                <button type="button" className={ru.cardAction} onClick={() => setStudent(s)}>
                  {[s.firstName, s.lastName].filter(Boolean).join(' ')} · {s.admissionNumber}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {data && (
        <section className={ru.card}>
          <h3 className={ru.cardTitle}>Registrations ({data.rows.length})</h3>
          <p className="mb-2 text-xs text-gray-500">{data.courseCounts.map((c) => `${c.courseCode}: ${c.students}`).join(' · ')}</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-gray-500">
                <th className="py-2">Student</th>
                <th>Sem</th>
                <th>Credits</th>
                <th>Courses</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r._id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="py-1.5">{r.student ? `${r.student.firstName} ${r.student.lastName || ''} (${r.student.admissionNumber})` : '–'}</td>
                  <td>{r.semester}</td>
                  <td>{r.credits}</td>
                  <td className="text-xs">{r.courses.join(', ')}</td>
                  <td>
                    {words(r.status)}
                    {(r.notEnrolled || []).length > 0 && (
                      <ul className="text-xs text-amber-700 dark:text-amber-400" aria-label={`Not enrolled yet, ${r.student?.admissionNumber}`}>
                        {(r.notEnrolled || []).map((g) => (
                          <li key={g.courseCode}>
                            Not in {g.courseCode}: {GAP_TEXT[g.reason]}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="text-right">
                    {(r.notEnrolled || []).some((g) => g.reason === 'no_section' || g.reason === 'full') && (
                      <button
                        type="button"
                        className={ru.cardAction}
                        aria-label={`Try again to enroll ${r.student?.admissionNumber}`}
                        onClick={async () => {
                          try {
                            await collegeApi.enroll(r._id);
                            load();
                          } catch (err) {
                            setError(errorMessage(err, 'Could not enroll'));
                          }
                        }}
                      >
                        Try again
                      </button>
                    )}
                    {r.status !== 'approved' && (
                      <button
                        type="button"
                        className={ru.cardAction}
                        onClick={async () => {
                          try {
                            await collegeApi.approve(r._id);
                            load();
                          } catch (err) {
                            setError(errorMessage(err, 'Could not approve'));
                          }
                        }}
                      >
                        Approve {r.student?.admissionNumber}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

// ——— University exams ———

type ExamFormState = { name: string; termId: string; kind: 'regular' | 'supplementary'; fee: string; feePerBacklog: string; minAttendance: string; papers: { courseCode: string; date: string; session: 'FN' | 'AN' }[]; rooms: { name: string; capacity: string; columns: string }[] };

function ExamsTab({ terms }: { terms: Term[] }) {
  const [exams, setExams] = useState<UniExam[]>([]);
  const [form, setForm] = useState<ExamFormState | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    collegeApi
      .exams()
      .then((r) => setExams(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load exams')));
  }, []);
  useEffect(load, [load]);

  const save = async () => {
    if (!form) return;
    setError('');
    try {
      await collegeApi.createExam({
        name: form.name,
        termId: form.termId,
        kind: form.kind,
        fee: Math.round(Number(form.fee || 0) * 100),
        feePerBacklog: Math.round(Number(form.feePerBacklog || 0) * 100),
        minAttendance: Number(form.minAttendance) || 0,
        papers: form.papers.filter((p) => p.courseCode && p.date) as UniExam['papers'],
        rooms: form.rooms.filter((r) => r.name).map((r) => ({ name: r.name, capacity: Number(r.capacity) || 1, columns: Number(r.columns) || 4 })),
      });
      setForm(null);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not create the exam'));
    }
  };

  const open = exams.find((e) => e._id === openId);
  if (open) return <ExamDetail exam={open} onBack={() => { setOpenId(null); load(); }} />;
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {form ? (
        <div className="space-y-3" aria-label="University exam form">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={ru.label}>
              Name
              <input className={ru.input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="End semester May 2027" />
            </label>
            <label className={ru.label}>
              Term
              <select className={ru.select} value={form.termId} onChange={(e) => setForm({ ...form, termId: e.target.value })}>
                {terms.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={ru.label}>
              Kind
              <select className={ru.select} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'regular' | 'supplementary' })}>
                <option value="regular">Regular</option>
                <option value="supplementary">Supplementary (re-exam)</option>
              </select>
            </label>
            <label className={ru.label}>
              Exam fee (₹)
              <input className={ru.input} inputMode="decimal" value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
            </label>
            <label className={ru.label}>
              Fee per backlog paper (₹)
              <input className={ru.input} inputMode="decimal" value={form.feePerBacklog} onChange={(e) => setForm({ ...form, feePerBacklog: e.target.value })} />
            </label>
            <label className={ru.label}>
              Attendance needed (%)
              <input className={ru.input} inputMode="numeric" value={form.minAttendance} onChange={(e) => setForm({ ...form, minAttendance: e.target.value })} />
            </label>
          </div>
          <fieldset>
            <legend className="text-sm font-semibold">Papers</legend>
            {form.papers.map((p, i) => (
              <div key={i} className="mt-2 flex flex-wrap items-end gap-2">
                <input aria-label={`Paper ${i + 1} course`} className={ru.input} placeholder="Course code" value={p.courseCode} onChange={(e) => setForm({ ...form, papers: form.papers.map((x, j) => (j === i ? { ...x, courseCode: e.target.value.toUpperCase() } : x)) })} />
                <input aria-label={`Paper ${i + 1} date`} type="date" className={ru.input} value={p.date} onChange={(e) => setForm({ ...form, papers: form.papers.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) })} />
                <select aria-label={`Paper ${i + 1} session`} className={ru.select} value={p.session} onChange={(e) => setForm({ ...form, papers: form.papers.map((x, j) => (j === i ? { ...x, session: e.target.value as 'FN' | 'AN' } : x)) })}>
                  <option value="FN">Morning</option>
                  <option value="AN">Afternoon</option>
                </select>
              </div>
            ))}
            <button type="button" className={`${ru.btnGhost} mt-2`} onClick={() => setForm({ ...form, papers: [...form.papers, { courseCode: '', date: '', session: 'FN' }] })}>
              + Add paper
            </button>
          </fieldset>
          <fieldset>
            <legend className="text-sm font-semibold">Rooms</legend>
            {form.rooms.map((r, i) => (
              <div key={i} className="mt-2 flex flex-wrap items-end gap-2">
                <input aria-label={`Room ${i + 1} name`} className={ru.input} placeholder="Room" value={r.name} onChange={(e) => setForm({ ...form, rooms: form.rooms.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                <input aria-label={`Room ${i + 1} seats`} className={ru.input} placeholder="Seats" value={r.capacity} onChange={(e) => setForm({ ...form, rooms: form.rooms.map((x, j) => (j === i ? { ...x, capacity: e.target.value } : x)) })} />
              </div>
            ))}
            <button type="button" className={`${ru.btnGhost} mt-2`} onClick={() => setForm({ ...form, rooms: [...form.rooms, { name: '', capacity: '30', columns: '5' }] })}>
              + Add room
            </button>
          </fieldset>
          <div className="flex gap-2">
            <button type="button" className={ru.btnPrimary} onClick={save}>
              Create exam
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex justify-end">
            <button
              type="button"
              className={ru.btnPrimary}
              disabled={!terms.length}
              onClick={() => setForm({ name: '', termId: terms[0]?._id || '', kind: 'regular', fee: '0', feePerBacklog: '0', minAttendance: '75', papers: [], rooms: [] })}
            >
              New university exam
            </button>
          </div>
          {exams.length === 0 ? (
            <p className="text-sm text-gray-500">No university exams yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {exams.map((e) => (
                <li key={e._id} className="flex items-center justify-between py-2">
                  <div>
                    <p className="font-medium">{e.name}</p>
                    <p className="text-xs text-gray-500">
                      {UNI_STATUS_LABEL[e.status]} · {e.kind === 'regular' ? 'Regular' : 'Supplementary'} · {e.papers.length} papers
                    </p>
                  </div>
                  <button type="button" className={ru.btnSecondary} onClick={() => setOpenId(e._id)}>
                    Open {e.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

type Sub = 'forms' | 'seating' | 'marks' | 'results' | 'files';

function ExamDetail({ exam: initial, onBack }: { exam: UniExam; onBack: () => void }) {
  const { user } = useAuth();
  const isAdmin = String(user?.role) === 'admin';
  const [exam, setExam] = useState(initial);
  const [sub, setSub] = useState<Sub>('forms');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const move = async (to: UniExam['status']) => {
    setError('');
    try {
      setExam((await collegeApi.setStatus(exam._id, to)).data);
      setNotice(`${exam.name}: ${UNI_STATUS_LABEL[to]}.`);
    } catch (err) {
      setError(errorMessage(err, 'Could not change the exam'));
    }
  };
  return (
    <div className="space-y-3">
      <button type="button" className={ru.btnGhost} onClick={onBack}>
        ← University exams
      </button>
      <div className={ru.cardHead}>
        <div>
          <h3 className="text-lg font-semibold">{exam.name}</h3>
          <p className="text-xs text-gray-500">
            {UNI_STATUS_LABEL[exam.status]} · fee {rupees(exam.fee)}
            {exam.feePerBacklog ? ` + ${rupees(exam.feePerBacklog)} a backlog` : ''} · attendance {exam.minAttendance}%
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {UNI_NEXT[exam.status]
            .filter((n) => exam.status !== 'published' || isAdmin)
            .map((n) => (
              <button key={n.to} type="button" className={n.to === 'published' || n.to === 'forms_open' || n.to === 'marks_open' ? ru.btnPrimary : ru.btnGhost} onClick={() => move(n.to)}>
                {n.label}
              </button>
            ))}
        </div>
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <div role="tablist" className="flex flex-wrap gap-1">
        {(
          [
            ['forms', 'Forms'],
            ['seating', 'Seating'],
            ['marks', 'Marks'],
            ['results', 'Results'],
            ['files', 'ABC and DigiLocker'],
          ] as [Sub, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={sub === id} className={sub === id ? ru.tabActive : ru.tab} onClick={() => setSub(id)}>
            {label}
          </button>
        ))}
      </div>
      {sub === 'forms' && <FormsPanel exam={exam} />}
      {sub === 'seating' && <SeatingPanel exam={exam} />}
      {sub === 'marks' && <MarksPanel exam={exam} />}
      {sub === 'results' && <ResultsPanel exam={exam} isAdmin={isAdmin} />}
      {sub === 'files' && <FilesPanel exam={exam} />}
    </div>
  );
}

function FormsPanel({ exam }: { exam: UniExam }) {
  const [forms, setForms] = useState<ExamForm[]>([]);
  const [ticket, setTicket] = useState<HallTicket | null>(null);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const load = useCallback(() => {
    collegeApi
      .forms(exam._id)
      .then((r) => setForms(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load forms')));
  }, [exam._id]);
  useEffect(load, [load]);
  const decide = async (f: ExamForm, body: Record<string, unknown>) => {
    setError('');
    try {
      await collegeApi.decide(f._id, body);
    } catch (err) {
      setError(errorMessage(err, 'Could not update the form'));
    }
    load();
  };
  if (ticket)
    return (
      <div className="space-y-2">
        <div className="flex justify-between print:hidden">
          <button type="button" className={ru.btnGhost} onClick={() => setTicket(null)}>
            ← Forms
          </button>
          <button type="button" className={ru.btnPrimary} onClick={() => window.print()}>
            Print
          </button>
        </div>
        <HallTicketView ticket={ticket} />
      </div>
    );
  return (
    <section className={ru.card}>
      {error && <p className={ru.alertError}>{error}</p>}
      {forms.length === 0 ? (
        <p className="text-sm text-gray-500">No forms yet. Open exam forms so students can fill them in.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-gray-500">
              <th className="py-2">Student</th>
              <th>Papers</th>
              <th>Fee</th>
              <th>Attendance</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {forms.map((f) => {
              const who = f.student ? `${f.student.firstName} ${f.student.lastName || ''}`.trim() : '–';
              return (
                <tr key={f._id} className="border-t border-gray-100 align-top dark:border-gray-800">
                  <td className="py-1.5">
                    {who}
                    <span className="block text-xs text-gray-500">{f.student?.admissionNumber}</span>
                  </td>
                  <td className="text-xs">{f.courses.map((c) => c.courseCode + (c.backlog ? '*' : '')).join(', ')}</td>
                  <td>
                    {rupees(f.fee)}
                    {f.fee > 0 && (
                      <label className="ml-1 text-xs">
                        <input type="checkbox" aria-label={`Fee paid: ${who}`} checked={f.feePaid} disabled={f.status === 'approved'} onChange={(e) => decide(f, { feePaid: e.target.checked })} /> paid
                      </label>
                    )}
                  </td>
                  <td className={f.shortage ? 'text-amber-700' : ''}>
                    {f.attendancePercent === null ? '–' : `${f.attendancePercent}%`}
                    {f.condoned && <span className="block text-xs">condoned</span>}
                    {f.shortage && f.status === 'submitted' && (
                      <span className="mt-1 flex gap-1">
                        <input aria-label={`Condone reason for ${who}`} className={`w-36 ${ru.field}`} placeholder="Reason" value={reason[f._id] || ''} onChange={(e) => setReason({ ...reason, [f._id]: e.target.value })} />
                        <button type="button" className={ru.cardAction} onClick={() => decide(f, { condoned: true, condoneReason: reason[f._id] })}>
                          Condone
                        </button>
                      </span>
                    )}
                  </td>
                  <td>
                    {words(f.status)}
                    {f.hallTicketNumber && <span className="block text-xs">{f.hallTicketNumber}</span>}
                  </td>
                  <td className="space-x-2 text-right">
                    {f.status === 'submitted' && (
                      <>
                        <button type="button" className={ru.cardAction} onClick={() => decide(f, { status: 'approved' })}>
                          Approve {f.student?.admissionNumber}
                        </button>
                        <button type="button" className={ru.cardAction} onClick={() => decide(f, { status: 'rejected', reason: reason[f._id] || '' })}>
                          Reject
                        </button>
                      </>
                    )}
                    {f.status === 'approved' && (
                      <button
                        type="button"
                        className={ru.cardAction}
                        onClick={async () => {
                          try {
                            setTicket((await collegeApi.hallTicket(f._id)).data);
                          } catch (err) {
                            setError(errorMessage(err, 'Could not open the hall ticket'));
                          }
                        }}
                      >
                        Hall ticket
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="mt-2 text-xs text-gray-500">* backlog paper</p>
    </section>
  );
}

function SeatingPanel({ exam }: { exam: UniExam }) {
  const [plan, setPlan] = useState<SeatingSlot[] | null>(null);
  const [error, setError] = useState('');
  const run = async () => {
    setError('');
    try {
      setPlan((await collegeApi.seating(exam._id)).data);
    } catch (err) {
      setError(errorMessage(err, 'Could not plan the seating'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      <p className="text-sm text-gray-600">
        Seats every approved candidate, mixing papers so neighbours write different courses. Rooms: {exam.rooms.map((r) => `${r.name} (${r.capacity})`).join(', ') || 'none yet'}.
      </p>
      <div className="flex gap-2 print:hidden">
        <button type="button" className={ru.btnPrimary} onClick={run}>
          Plan seating
        </button>
        {plan && (
          <button type="button" className={ru.btnSecondary} onClick={() => window.print()}>
            Print
          </button>
        )}
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {plan?.map((slot) => (
        <div key={`${slot.date}-${slot.session}`} className={ru.cardMuted}>
          <h4 className="text-sm font-semibold">
            {shortDate(slot.date)} {slot.session === 'FN' ? 'morning' : 'afternoon'} · {slot.candidates} candidates
          </h4>
          {slot.rooms.map((r) => (
            <div key={r.room} className="mt-2">
              <p className="text-xs font-semibold">{r.room}</p>
              <div className="mt-1 grid gap-1 text-xs" style={{ gridTemplateColumns: `repeat(${Math.max(1, r.columns)}, minmax(0, 1fr))` }}>
                {r.seats.map((s) => (
                  <div key={s.seat} className="rounded border border-gray-300 p-1">
                    <span className="font-semibold">{s.seat}</span> {s.admissionNumber} <span className="text-gray-500">{s.courseCode}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

function MarksPanel({ exam }: { exam: UniExam }) {
  const codes = [...new Set(exam.papers.map((p) => p.courseCode))];
  const [code, setCode] = useState(codes[0] || '');
  const [typed, setTyped] = useState('');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        {codes.length > 0 && (
          <label className={ru.label}>
            Course
            <select className={ru.select} value={code} onChange={(e) => setCode(e.target.value)}>
              {codes.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        <label className={ru.label}>
          Or type a course code
          <input className={ru.input} value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} />
        </label>
        <button type="button" className={ru.btnSecondary} onClick={() => typed && setCode(typed)}>
          Open
        </button>
      </div>
      {code && <CollegeMarkSheet key={code} examId={exam._id} courseCode={code} />}
    </div>
  );
}

function ResultsPanel({ exam, isAdmin }: { exam: UniExam; isAdmin: boolean }) {
  const [data, setData] = useState<ExamResults | null>(null);
  const [grace, setGrace] = useState('');
  const [course, setCourse] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    collegeApi
      .examResults(exam._id)
      .then((r) => setData(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load results')));
  }, [exam._id]);
  useEffect(load, [load]);
  const moderate = async () => {
    setError('');
    try {
      const r = await collegeApi.moderate(exam._id, { marks: Number(grace), courseCode: course || undefined });
      setNotice(`Grace marks moved ${r.data.lifted} result${r.data.lifted === 1 ? '' : 's'} to a pass.`);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not moderate'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {data && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-gray-500">
              <th className="py-2">Course</th>
              <th>Candidates</th>
              <th>Entered</th>
              <th>Passed</th>
              <th>Failed</th>
              <th>Absent</th>
            </tr>
          </thead>
          <tbody>
            {data.courses.map((c) => (
              <tr key={c.courseCode} className="border-t border-gray-100 dark:border-gray-800">
                <td className="py-1.5">
                  {c.courseCode} {c.title}
                </td>
                <td>{c.candidates ?? '–'}</td>
                <td>{c.entered}</td>
                <td>{c.passed}</td>
                <td className={c.failed ? 'text-red-700' : ''}>{c.failed}</td>
                <td>{c.absent}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {isAdmin && exam.status === 'marks_open' && (
        <div className="flex flex-wrap items-end gap-2" aria-label="Moderation">
          <label className={ru.label}>
            Grace marks (up to)
            <input className={ru.input} inputMode="numeric" value={grace} onChange={(e) => setGrace(e.target.value)} />
          </label>
          <label className={ru.label}>
            Only this course (optional)
            <input className={ru.input} value={course} onChange={(e) => setCourse(e.target.value.toUpperCase())} />
          </label>
          <button type="button" className={ru.btnSecondary} onClick={moderate} disabled={!grace}>
            Apply grace marks
          </button>
        </div>
      )}
    </section>
  );
}

function FilesPanel({ exam }: { exam: UniExam }) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [missing, setMissing] = useState<string[]>([]);
  const slug = exam.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const abc = async () => {
    setError('');
    try {
      const r = (await collegeApi.abc(exam._id)).data;
      setMissing(r.missingApaar || []);
      downloadCsv(`abc-credits-${slug}.csv`, toCsv(r.columns, r.rows));
    } catch (err) {
      setError(errorMessage(err, 'Could not build the ABC file'));
    }
  };
  const nad = async () => {
    setError('');
    try {
      const r = (await collegeApi.nad(exam._id)).data;
      downloadCsv(`nad-marksheets-${slug}.csv`, toCsv(r.columns, r.rows));
    } catch (err) {
      setError(errorMessage(err, 'Could not build the DigiLocker file'));
    }
  };
  return (
    <section className={`${ru.card} space-y-3`}>
      <p className="text-sm text-gray-600">After results are published, download the credits file for the Academic Bank of Credits and the marksheet file for NAD / DigiLocker, then upload them on those portals. Direct upload switches on once the college’s NAD registration is in place.</p>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {missing.length > 0 && <p className={ru.alertError}>No APAAR ID for: {missing.join(', ')}. Their credits cannot reach ABC until it is added.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ru.btnPrimary} onClick={abc} disabled={exam.status !== 'published'}>
          Download ABC credits file
        </button>
        <button
          type="button"
          className={ru.btnSecondary}
          disabled={exam.status !== 'published'}
          onClick={async () => {
            try {
              const r = await collegeApi.abcUploaded(exam._id);
              setNotice(`Marked ${r.data.marked} results as uploaded to ABC.`);
            } catch (err) {
              setError(errorMessage(err, 'Could not mark as uploaded'));
            }
          }}
        >
          Mark as uploaded to ABC
        </button>
        <button type="button" className={ru.btnSecondary} onClick={nad} disabled={exam.status !== 'published'}>
          Download DigiLocker (NAD) file
        </button>
      </div>
    </section>
  );
}

export default RegistrarCollege;
