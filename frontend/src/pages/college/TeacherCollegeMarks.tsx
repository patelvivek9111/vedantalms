import React, { useEffect, useState } from 'react';
import { ru } from '../registrar/registrarUi';
import { errorMessage } from '../registrar/sisPeopleApi';
import { Course, UNI_STATUS_LABEL, UniExam, collegeApi } from '../registrar/collegeApi';
import { CollegeMarkSheet } from './CollegeMarkSheet';

/** Course teachers enter internal and external marks for the courses they teach. */
export function TeacherCollegeMarks() {
  const [exams, setExams] = useState<UniExam[]>([]);
  const [courses, setCourses] = useState<(Course & { termIds: string[]; examIds: string[] })[]>([]);
  const [examId, setExamId] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([collegeApi.exams(), collegeApi.myCourses()])
      .then(([e, c]) => {
        const open = e.data.filter((x) => ['marks_open', 'published', 'forms_closed'].includes(x.status));
        setExams(open);
        setCourses(c.data);
        if (open[0]) setExamId(open[0]._id);
      })
      .catch((err) => setError(errorMessage(err, 'Could not load your courses')));
  }, []);

  const exam = exams.find((e) => e._id === examId);
  const mine = courses.filter((c) => !exam || c.termIds.includes(exam.termId) || c.examIds.includes(exam._id));
  useEffect(() => {
    setCode(mine[0]?.courseCode || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId, courses.length]);

  return (
    <div className={ru.shell}>
      <div className={ru.container}>
        <div>
          <h1 className={ru.title}>University marks</h1>
          <p className={ru.subtitle}>Enter internal and external marks for the courses you teach.</p>
        </div>
        {error && <p className={ru.alertError}>{error}</p>}
        {exams.length === 0 ? (
          <p className="text-sm text-slate-500">No university exam is ready for marks yet.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <label className={ru.label}>
                Exam
                <select className={ru.select} value={examId} onChange={(e) => setExamId(e.target.value)}>
                  {exams.map((e) => (
                    <option key={e._id} value={e._id}>
                      {e.name} ({UNI_STATUS_LABEL[e.status]})
                    </option>
                  ))}
                </select>
              </label>
              <label className={ru.label}>
                Course
                <select className={ru.select} value={code} onChange={(e) => setCode(e.target.value)}>
                  {mine.map((c) => (
                    <option key={c._id} value={c.courseCode}>
                      {c.courseCode} {c.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {examId && code ? <CollegeMarkSheet key={`${examId}-${code}`} examId={examId} courseCode={code} /> : <p className="text-sm text-slate-500">None of your courses are in this exam.</p>}
          </>
        )}
      </div>
    </div>
  );
}

export default TeacherCollegeMarks;
