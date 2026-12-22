import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ru } from './registrarUi';
import { errorMessage } from './sisPeopleApi';
import { studentName } from './attendanceApi';
import { ClassGroup, currentAcademicYear, timetableApi } from './timetableApi';
import { EXAM_STATUS_LABEL, Exam, ExamSettings, Grade, NEXT_STATUS, Paper, Progress, Promotion, RESULT_LABEL, examsApi, fmtDate, fmtPct } from './examsApi';
import { MarkSheet } from '../exams/MarkSheet';
import { ClassRecords } from '../exams/ClassRecords';
import { termsOf } from '../exams/TeacherExams';

type Tab = 'exams' | 'results' | 'settings';

const yearsAround = (y: string) => {
  const a = Number(y.slice(0, 4));
  return [a - 1, a, a + 1].map((n) => `${n}-${String((n + 1) % 100).padStart(2, '0')}`);
};

/** The Office's exams desk: set up exams and date sheets, follow marks entry, results, promotion and report-card settings. */
export function RegistrarExams() {
  const [tab, setTab] = useState<Tab>('exams');
  const [year, setYear] = useState(currentAcademicYear());
  const [exams, setExams] = useState<Exam[]>([]);
  const [error, setError] = useState('');

  const loadExams = useCallback(() => {
    examsApi
      .list(year)
      .then((r) => setExams(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load exams')));
  }, [year]);
  useEffect(loadExams, [loadExams]);

  return (
    <div className={ru.page}>
      <div className={ru.headerRow}>
        <div>
          <h2 className={ru.title}>Exams and report cards</h2>
          <p className={ru.subtitle}>Exams and date sheets, marks entry, results, promotion and report cards.</p>
        </div>
        <label className={ru.label}>
          Year
          <select className={ru.select} value={year} onChange={(e) => setYear(e.target.value)}>
            {yearsAround(currentAcademicYear()).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
      </div>
      <div role="tablist" className="flex gap-1">
        {(
          [
            ['exams', 'Exams'],
            ['results', 'Results and promotion'],
            ['settings', 'Report card settings'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? ru.tabActive : ru.tab} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {error && <p className={ru.alertError}>{error}</p>}
      {tab === 'exams' && <ExamsTab year={year} exams={exams} reload={loadExams} />}
      {tab === 'results' && <ResultsTab year={year} terms={termsOf(exams)} />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  );
}

// ——— Exams ———

type Form = { name: string; term: string; weight: string; classLevels: string; components: { label: string; maxMarks: string; key?: string }[]; papers: Paper[] };
const blankForm = (): Form => ({ name: '', term: 'Term 1', weight: '1', classLevels: '', components: [{ label: 'Theory', maxMarks: '80' }, { label: 'Internal', maxMarks: '20' }], papers: [] });

function ExamsTab({ year, exams, reload }: { year: string; exams: Exam[]; reload: () => void }) {
  const { user } = useAuth();
  const isAdmin = String(user?.role) === 'admin';
  const [form, setForm] = useState<Form | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const startEdit = (e: Exam) => {
    setEditId(e._id);
    setForm({
      name: e.name,
      term: e.term,
      weight: String(e.weight ?? 1),
      classLevels: e.classLevels.join(', '),
      components: e.components.map((c) => ({ key: c.key, label: c.label, maxMarks: String(c.maxMarks) })),
      papers: e.papers.map((p) => ({ ...p, date: String(p.date).slice(0, 10) })),
    });
  };

  const save = async () => {
    if (!form) return;
    setError('');
    const body = {
      academicYear: year,
      name: form.name.trim(),
      term: form.term.trim(),
      weight: Number(form.weight) || 1,
      classLevels: form.classLevels.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean),
      components: form.components.filter((c) => c.label.trim()).map((c) => ({ key: c.key, label: c.label.trim(), maxMarks: Number(c.maxMarks) })),
      papers: form.papers.filter((p) => p.subject && p.date),
    };
    if (!body.name || !body.classLevels.length) {
      setError('Give the exam a name and at least one class.');
      return;
    }
    try {
      if (editId) await examsApi.update(editId, body);
      else await examsApi.create(body);
      setNotice(editId ? 'Exam updated.' : 'Exam created as a draft. Open marks entry when you are ready.');
      setForm(null);
      setEditId(null);
      reload();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the exam'));
    }
  };

  const move = async (e: Exam, to: Exam['status']) => {
    setError('');
    try {
      await examsApi.setStatus(e._id, to);
      setNotice(`${e.name}: ${EXAM_STATUS_LABEL[to]}.`);
      reload();
    } catch (err) {
      setError(errorMessage(err, 'Could not change the exam'));
    }
  };

  const open = exams.find((e) => e._id === openId);

  return (
    <div className="space-y-4">
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      {open ? (
        <ExamDetail exam={open} onBack={() => setOpenId(null)} />
      ) : form ? (
        <section className={ru.card} aria-label="Exam form">
          <h3 className={ru.cardTitle}>{editId ? 'Edit exam' : 'New exam'}</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <label className={ru.label}>
              Name
              <input className={ru.input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Half-yearly" />
            </label>
            <label className={ru.label}>
              Term
              <input className={ru.input} value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} />
            </label>
            <label className={ru.label}>
              Weight in the term
              <input className={ru.input} inputMode="decimal" value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} />
            </label>
            <label className={ru.label}>
              Classes
              <input className={ru.input} value={form.classLevels} onChange={(e) => setForm({ ...form, classLevels: e.target.value })} placeholder="6, 7, 8" />
            </label>
          </div>
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold">Marks columns</legend>
            {form.components.map((c, i) => (
              <div key={i} className="mt-2 flex items-end gap-2">
                <label className={ru.label}>
                  Column
                  <input className={ru.input} value={c.label} onChange={(e) => setForm({ ...form, components: form.components.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                </label>
                <label className={ru.label}>
                  Out of
                  <input className={ru.input} inputMode="numeric" value={c.maxMarks} onChange={(e) => setForm({ ...form, components: form.components.map((x, j) => (j === i ? { ...x, maxMarks: e.target.value } : x)) })} />
                </label>
                <button type="button" className={ru.btnGhost} onClick={() => setForm({ ...form, components: form.components.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className={`${ru.btnGhost} mt-2`} onClick={() => setForm({ ...form, components: [...form.components, { label: '', maxMarks: '10' }] })}>
              + Add column
            </button>
          </fieldset>
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold">Date sheet</legend>
            {form.papers.map((p, i) => {
              const upd = (patch: Partial<Paper>) => setForm({ ...form, papers: form.papers.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <div key={i} className="mt-2 grid items-end gap-2 sm:grid-cols-7">
                  <label className={ru.label}>
                    Class
                    <input className={ru.input} value={p.classLevel} onChange={(e) => upd({ classLevel: e.target.value })} />
                  </label>
                  <label className={`${ru.label} sm:col-span-2`}>
                    Subject
                    <input className={ru.input} value={p.subject} onChange={(e) => upd({ subject: e.target.value })} />
                  </label>
                  <label className={ru.label}>
                    Date
                    <input type="date" className={ru.input} value={p.date} onChange={(e) => upd({ date: e.target.value })} />
                  </label>
                  <label className={ru.label}>
                    From
                    <input type="time" className={ru.input} value={p.start || ''} onChange={(e) => upd({ start: e.target.value })} />
                  </label>
                  <label className={ru.label}>
                    To
                    <input type="time" className={ru.input} value={p.end || ''} onChange={(e) => upd({ end: e.target.value })} />
                  </label>
                  <button type="button" className={ru.btnGhost} onClick={() => setForm({ ...form, papers: form.papers.filter((_, j) => j !== i) })}>
                    Remove
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              className={`${ru.btnGhost} mt-2`}
              onClick={() => setForm({ ...form, papers: [...form.papers, { classLevel: form.classLevels.split(/[,\s]+/)[0] || '', subject: '', date: '', start: '09:00', end: '12:00' }] })}
            >
              + Add paper
            </button>
          </fieldset>
          <div className="mt-4 flex gap-2">
            <button type="button" className={ru.btnPrimary} onClick={save}>
              {editId ? 'Save exam' : 'Create exam'}
            </button>
            <button type="button" className={ru.btnGhost} onClick={() => { setForm(null); setEditId(null); }}>
              Cancel
            </button>
          </div>
        </section>
      ) : (
        <section className={ru.card}>
          <div className={ru.cardHead}>
            <h3 className={ru.cardTitle}>Exams in {year}</h3>
            <button type="button" className={ru.btnPrimary} onClick={() => { setEditId(null); setForm(blankForm()); setNotice(''); }}>
              New exam
            </button>
          </div>
          {exams.length === 0 ? (
            <p className="text-sm text-gray-500">No exams yet. Create one to set its marks columns and date sheet.</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {exams.map((e) => (
                <li key={e._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <p className="font-medium">
                      {e.name} <span className="text-xs text-gray-500">({e.term})</span>
                    </p>
                    <p className="text-xs text-gray-500">
                      {EXAM_STATUS_LABEL[e.status]} · classes {e.classLevels.join(', ')} · out of {e.components.reduce((a, c) => a + c.maxMarks, 0)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button type="button" className={ru.btnSecondary} onClick={() => setOpenId(e._id)}>
                      Marks
                    </button>
                    {e.status !== 'published' && (
                      <button type="button" className={ru.btnGhost} onClick={() => startEdit(e)}>
                        Edit
                      </button>
                    )}
                    {NEXT_STATUS[e.status]
                      .filter((s) => e.status !== 'published' || isAdmin)
                      .map((s) => (
                        <button key={s.to} type="button" className={s.to === 'published' || s.to === 'marks_open' ? ru.btnPrimary : ru.btnGhost} onClick={() => move(e, s.to)}>
                          {s.label}
                        </button>
                      ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function ExamDetail({ exam, onBack }: { exam: Exam; onBack: () => void }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    examsApi
      .progress(exam._id)
      .then((r) => setProgress(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load progress')));
  }, [exam._id]);
  useEffect(load, [load]);

  if (sheet)
    return (
      <div className="space-y-2">
        <button type="button" className={ru.btnGhost} onClick={() => { setSheet(null); load(); }}>
          ← {exam.name}
        </button>
        <MarkSheet examId={exam._id} classSubjectId={sheet} />
      </div>
    );

  const papers = [...exam.papers].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return (
    <div className="space-y-4">
      <button type="button" className={ru.btnGhost} onClick={onBack}>
        ← All exams
      </button>
      {error && <p className={ru.alertError}>{error}</p>}
      <section className={ru.card}>
        <h3 className={ru.cardTitle}>
          {exam.name}: marks entry ({EXAM_STATUS_LABEL[exam.status]})
        </h3>
        {!progress ? (
          <p className="text-sm text-gray-500">Loading…</p>
        ) : progress.rows.length === 0 ? (
          <p className="text-sm text-gray-500">No classes with subjects for this exam yet. Set up classes and subjects in Timetable.</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-gray-500">
                <th className="py-2">Class</th>
                <th>Subject</th>
                <th>Teacher</th>
                <th>Entered</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {progress.rows.map((r) => (
                <tr key={r.classSubjectId} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="py-1.5">{r.classLabel}</td>
                  <td>{r.subject}</td>
                  <td>{r.teacher || '–'}</td>
                  <td className={r.entered < r.students ? 'text-amber-700' : 'text-emerald-700'}>
                    {r.entered} / {r.students}
                  </td>
                  <td className="text-right">
                    <button type="button" className={ru.cardAction} onClick={() => setSheet(r.classSubjectId)}>
                      Open sheet
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {papers.length > 0 && (
        <section className={ru.card}>
          <div className={ru.cardHead}>
            <h3 className={ru.cardTitle}>Date sheet</h3>
            <button type="button" className={`${ru.btnSecondary} print:hidden`} onClick={() => window.print()}>
              Print
            </button>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase text-gray-500">
                <th className="py-2">Date</th>
                <th>Class</th>
                <th>Subject</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {papers.map((p, i) => (
                <tr key={p._id || i} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="py-1.5">{fmtDate(p.date)}</td>
                  <td>{p.classLevel}</td>
                  <td>{p.subject}</td>
                  <td>{[p.start, p.end].filter(Boolean).join('–')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

// ——— Results and promotion ———

function ResultsTab({ year, terms }: { year: string; terms: string[] }) {
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [classId, setClassId] = useState('');
  const [view, setView] = useState<'records' | 'promotion'>('records');
  useEffect(() => {
    timetableApi
      .classes(year)
      .then((r) => {
        setClasses(r.data);
        setClassId(r.data[0]?._id || '');
      })
      .catch(() => setClasses([]));
  }, [year]);

  if (!classes.length) return <p className="text-sm text-gray-500">No classes for {year} yet. Set them up in Timetable.</p>;
  return (
    <section className={`${ru.card} space-y-3`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className={ru.label}>
          Class
          <select className={ru.select} value={classId} onChange={(e) => setClassId(e.target.value)}>
            {classes.map((c) => (
              <option key={c._id} value={c._id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div role="tablist" className="flex gap-1">
          <button role="tab" aria-selected={view === 'records'} className={view === 'records' ? ru.tabActive : ru.tab} onClick={() => setView('records')}>
            Records and report cards
          </button>
          <button role="tab" aria-selected={view === 'promotion'} className={view === 'promotion' ? ru.tabActive : ru.tab} onClick={() => setView('promotion')}>
            Promotion
          </button>
        </div>
      </div>
      {classId && view === 'records' && <ClassRecords key={classId} classId={classId} terms={terms} />}
      {classId && view === 'promotion' && <PromotionPanel key={classId} classId={classId} />}
    </section>
  );
}

const MOVES = ['promoted', 'compartment', 'detained', 'graduated'];

function PromotionPanel({ classId }: { classId: string }) {
  const [data, setData] = useState<Promotion | null>(null);
  const [choice, setChoice] = useState<Record<string, { result: string; toClass: string }>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    examsApi
      .promotion(classId)
      .then((r) => {
        setData(r.data);
        setChoice(Object.fromEntries(r.data.rows.map((x) => [x.student._id, { result: x.suggested, toClass: x.toClass }])));
      })
      .catch((err) => setError(errorMessage(err, 'Could not load promotion')));
  }, [classId]);
  useEffect(load, [load]);

  const pending = useMemo(() => (data ? data.rows.filter((r) => !r.done) : []), [data]);
  if (!data) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-gray-500">Loading…</p>;

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const moves = pending.map((r) => ({ studentId: r.student._id, result: choice[r.student._id].result, toClass: choice[r.student._id].toClass, toSection: r.toSection, percent: r.percent }));
      const res = await examsApi.promote(classId, moves);
      setNotice(`${res.data.moved} student${res.data.moved === 1 ? '' : 's'} moved to ${data.nextYear}.`);
      load();
    } catch (err) {
      setError(errorMessage(err, 'Could not promote'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-sm text-gray-600">
        Suggested from this year’s results. Change any you need to, then move the class to {data.nextYear}. Students already moved are kept as they are.
      </p>
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase text-gray-500">
            <th className="py-2">Student</th>
            <th>Overall</th>
            <th>Result</th>
            <th>Decision</th>
            <th>To class</th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r) => {
            const c = choice[r.student._id];
            const name = studentName(r.student);
            return (
              <tr key={r.student._id} className="border-t border-gray-100 dark:border-gray-800">
                <td className="py-1.5 font-medium">{name}</td>
                <td>{fmtPct(r.percent)}</td>
                <td>{r.result ? RESULT_LABEL[r.result] : '–'}</td>
                {r.done ? (
                  <td colSpan={2} className="text-gray-500">
                    Done: {RESULT_LABEL[r.done.result]}
                    {r.done.toClass ? `, class ${r.done.toClass}` : ''}
                  </td>
                ) : (
                  <>
                    <td>
                      <select aria-label={`Decision for ${name}`} className="rounded border border-gray-300 px-2 py-1 dark:border-gray-600 dark:bg-gray-900" value={c?.result} onChange={(e) => setChoice({ ...choice, [r.student._id]: { ...c, result: e.target.value } })}>
                        {MOVES.map((m) => (
                          <option key={m} value={m}>
                            {RESULT_LABEL[m]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {c?.result === 'graduated' ? (
                        '–'
                      ) : (
                        <input aria-label={`Next class for ${name}`} className="w-20 rounded border border-gray-300 px-2 py-1 dark:border-gray-600 dark:bg-gray-900" value={c?.toClass || ''} onChange={(e) => setChoice({ ...choice, [r.student._id]: { ...c, toClass: e.target.value } })} />
                      )}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {pending.length > 0 && (
        <button type="button" className={ru.btnPrimary} onClick={run} disabled={busy}>
          {busy ? 'Moving…' : `Move ${pending.length} student${pending.length === 1 ? '' : 's'} to ${data.nextYear}`}
        </button>
      )}
    </div>
  );
}

// ——— Settings ———

function SettingsTab() {
  const [s, setS] = useState<ExamSettings | null>(null);
  const [areas, setAreas] = useState('');
  const [domains, setDomains] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    examsApi
      .settings()
      .then((r) => {
        setS(r.data);
        setAreas(r.data.coScholasticAreas.join('\n'));
        setDomains(r.data.hpcDomains.join('\n'));
      })
      .catch((err) => setError(errorMessage(err, 'Could not load settings')));
  }, []);
  if (!s) return error ? <p className={ru.alertError}>{error}</p> : <p className="text-sm text-gray-500">Loading…</p>;

  const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
  const setGrade = (i: number, patch: Partial<Grade>) => setS({ ...s, scale: s.scale.map((g, j) => (j === i ? { ...g, ...patch } : g)) });
  const save = async () => {
    setError('');
    setNotice('');
    try {
      const r = await examsApi.saveSettings({ ...s, coScholasticAreas: lines(areas), hpcDomains: lines(domains) });
      setS(r.data);
      setNotice('Settings saved.');
    } catch (err) {
      setError(errorMessage(err, 'Could not save settings'));
    }
  };

  return (
    <section className={`${ru.card} space-y-4`} aria-label="Report card settings">
      {error && <p className={ru.alertError}>{error}</p>}
      {notice && <p className={ru.alertOk}>{notice}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={ru.label}>
          Report card format
          <select className={ru.select} value={s.format} onChange={(e) => setS({ ...s, format: e.target.value as ExamSettings['format'] })}>
            <option value="cbse">CBSE (marks and grades)</option>
            <option value="state">State board (marks and division)</option>
            <option value="hpc">NEP holistic progress card</option>
          </select>
        </label>
        <label className={ru.label}>
          Pass mark (%)
          <input className={ru.input} inputMode="numeric" value={s.passPercent} onChange={(e) => setS({ ...s, passPercent: Number(e.target.value) || 0 })} />
        </label>
        <label className={ru.label}>
          Compartment allowed in up to
          <input className={ru.input} inputMode="numeric" value={s.compartmentSubjects} onChange={(e) => setS({ ...s, compartmentSubjects: Number(e.target.value) || 0 })} />
        </label>
        {s.format === 'state' && (
          <>
            {(
              [
                ['distinction', 'Distinction from (%)', 75],
                ['first', 'First division from (%)', 60],
                ['second', 'Second division from (%)', 45],
              ] as const
            ).map(([key, text, fallback]) => (
              <label key={key} className={ru.label}>
                {text}
                <input
                  className={ru.input}
                  inputMode="numeric"
                  value={s.divisions?.[key] ?? fallback}
                  onChange={(e) =>
                    setS({
                      ...s,
                      divisions: { distinction: 75, first: 60, second: 45, ...(s.divisions || {}), [key]: Number(e.target.value) || 0 },
                    })
                  }
                />
              </label>
            ))}
          </>
        )}
        <label className={ru.label}>
          Principal’s name
          <input className={ru.input} value={s.principalName} onChange={(e) => setS({ ...s, principalName: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.showRank} onChange={(e) => setS({ ...s, showRank: e.target.checked })} /> Show class rank (staff copies only)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.respectFeeHold} onChange={(e) => setS({ ...s, respectFeeHold: e.target.checked })} /> Hold report cards from parents while a fee hold is on
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={ru.label}>
          Co-scholastic areas (one per line)
          <textarea className={ru.input} rows={5} value={areas} onChange={(e) => setAreas(e.target.value)} />
        </label>
        <label className={ru.label}>
          Holistic progress domains (one per line)
          <textarea className={ru.input} rows={5} value={domains} onChange={(e) => setDomains(e.target.value)} />
        </label>
      </div>
      <fieldset>
        <legend className="text-sm font-semibold">Grading scale</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-4">
          {s.scale.map((g, i) => (
            <div key={i} className="flex items-end gap-1">
              <label className={ru.label}>
                Grade
                <input className={ru.input} value={g.grade} onChange={(e) => setGrade(i, { grade: e.target.value })} />
              </label>
              <label className={ru.label}>
                From %
                <input className={ru.input} inputMode="numeric" value={g.min} onChange={(e) => setGrade(i, { min: Number(e.target.value) || 0 })} />
              </label>
            </div>
          ))}
        </div>
      </fieldset>
      <button type="button" className={ru.btnPrimary} onClick={save}>
        Save settings
      </button>
    </section>
  );
}

export default RegistrarExams;
