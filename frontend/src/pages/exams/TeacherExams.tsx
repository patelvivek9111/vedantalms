import React, { useEffect, useMemo, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { MyClass, attendanceApi } from '../registrar/attendanceApi';
import { EXAM_STATUS_LABEL, Exam, MySheet, examsApi } from '../registrar/examsApi';
import { MarkSheet } from './MarkSheet';
import { ClassRecords } from './ClassRecords';

export const termsOf = (exams: Exam[]) => {
  const t = [...new Set(exams.map((e) => e.term).filter(Boolean))];
  return t.length ? t : ['Term 1', 'Term 2'];
};

/** Teachers: fill mark sheets for their subjects; class teachers also fill term records and see results. */
export function TeacherExams() {
  const [tab, setTab] = useState<'sheets' | 'class'>('sheets');
  const [sheets, setSheets] = useState<MySheet[] | null>(null);
  const [open, setOpen] = useState<MySheet | null>(null);
  const [myClasses, setMyClasses] = useState<MyClass[]>([]);
  const [classId, setClassId] = useState('');
  const [exams, setExams] = useState<Exam[]>([]);
  const [error, setError] = useState('');

  const loadSheets = () =>
    examsApi
      .mySheets()
      .then((r) => setSheets(r.data))
      .catch((err) => setError(errorMessage(err, 'Could not load your mark sheets')));

  useEffect(() => {
    loadSheets();
    examsApi
      .list()
      .then((r) => setExams(r.data))
      .catch(() => setExams([]));
    attendanceApi
      .myClasses()
      .then((r) => {
        const mine = r.data.filter((c) => c.isClassTeacher);
        setMyClasses(mine);
        if (mine.length) setClassId(mine[0]._id);
      })
      .catch(() => setMyClasses([]));
  }, []);

  const terms = useMemo(() => termsOf(exams), [exams]);
  const openCount = (sheets || []).filter((s) => s.status === 'marks_open' && s.entered < s.studentCount).length;

  return (
    <div className={ru.shell}>
      <div className={ru.container}>
        <div>
          <h1 className={ru.title}>Exams and marks</h1>
          <p className={ru.subtitle}>Enter marks for the subjects you teach. Class teachers also fill in term records and see their class’s results.</p>
        </div>
        <div role="tablist" className="flex gap-1">
          <button role="tab" aria-selected={tab === 'sheets'} className={tab === 'sheets' ? ru.tabActive : ru.tab} onClick={() => setTab('sheets')}>
            Mark sheets{openCount ? ` (${openCount} to finish)` : ''}
          </button>
          {myClasses.length > 0 && (
            <button role="tab" aria-selected={tab === 'class'} className={tab === 'class' ? ru.tabActive : ru.tab} onClick={() => setTab('class')}>
              My class
            </button>
          )}
        </div>
        {error && <p className={ru.alertError}>{error}</p>}

        {tab === 'sheets' &&
          (open ? (
            <div className="space-y-2">
              <button type="button" className={ru.btnGhost} onClick={() => setOpen(null)}>
                ← All mark sheets
              </button>
              <MarkSheet examId={open.examId} classSubjectId={open.classSubjectId} onSaved={loadSheets} />
            </div>
          ) : (
            <section className={ru.card}>
              {sheets === null ? (
                <p className="text-sm text-slate-500">Loading…</p>
              ) : sheets.length === 0 ? (
                <p className="text-sm text-slate-500">No exams are open for marks right now.</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sheets.map((s) => (
                    <li key={`${s.examId}-${s.classSubjectId}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <p className="font-medium">
                          {s.examName}: {s.subject}, class {s.classLabel}
                        </p>
                        <p className="text-xs text-slate-500">
                          {EXAM_STATUS_LABEL[s.status]} · {s.entered} of {s.studentCount} entered
                        </p>
                      </div>
                      <button type="button" className={s.status === 'marks_open' ? ru.btnPrimary : ru.btnSecondary} onClick={() => setOpen(s)}>
                        {s.status === 'marks_open' ? 'Enter marks' : 'View'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

        {tab === 'class' && classId && (
          <section className={ru.card}>
            {myClasses.length > 1 && (
              <label className={`${ru.label} mb-3 max-w-xs`}>
                Class
                <select className={ru.select} value={classId} onChange={(e) => setClassId(e.target.value)}>
                  {myClasses.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <ClassRecords key={classId} classId={classId} terms={terms} />
          </section>
        )}
      </div>
    </div>
  );
}

export default TeacherExams;
