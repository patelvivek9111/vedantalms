import React, { useEffect, useState } from 'react';
import { ru } from '../../pages/registrar/registrarUi';
import { errorMessage } from '../../pages/registrar/sisPeopleApi';
import type { ParentCourseGradebook } from '../../pages/parent/parentApi';
import StudentGradesView from './StudentGradesView';

/** The My Grades page for one course — used by parents and Office. */
export function StudentCourseGradesPanel({
  load,
  onBack,
}: {
  load: () => Promise<{ data: ParentCourseGradebook }>;
  onBack: () => void;
}) {
  const [data, setData] = useState<ParentCourseGradebook | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    load()
      .then((r) => {
        if (!cancelled) setData(r.data);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, 'Could not load these grades'));
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  if (error) {
    return (
      <div className="ms-theme ms-app space-y-3 text-ms-ink">
        <button type="button" className={ru.cardAction} onClick={onBack}>
          ← Courses
        </button>
        <p className={ru.alertError}>{error}</p>
      </div>
    );
  }
  if (!data) return <p className="ms-theme ms-app text-[16px] text-ms-muted">Loading grades…</p>;

  const sid = String(data.student._id);
  const grades: { [studentId: string]: { [assignmentId: string]: number } } = { [sid]: {} };
  const submissionMap: { [key: string]: string } = {};
  for (const submission of data.submissions || []) {
    const assignment = submission.assignment;
    const assignmentId = assignment && typeof assignment === 'object' ? assignment._id : assignment;
    if (!assignmentId) continue;
    submissionMap[`${sid}_${String(assignmentId)}`] = submission._id;
    if (typeof submission.grade === 'number') grades[sid][String(assignmentId)] = submission.grade;
  }

  return (
    <div className="ms-theme ms-app space-y-3 text-ms-ink">
      <button type="button" className={ru.cardAction} onClick={onBack}>
        ← Courses
      </button>
      <div className="overflow-x-auto">
        <StudentGradesView
          course={data.course}
          modules={data.modules}
          user={{ _id: data.student._id, firstName: data.student.firstName, lastName: data.student.lastName || '', role: 'student' }}
          gradingPeriods={data.gradingPeriods || []}
          gradingPeriodSettings={
            data.course.gradingPeriodSettings
              ? {
                  allowStudentAllPeriods: Boolean(data.course.gradingPeriodSettings.allowStudentAllPeriods),
                  displayTotalsForAllPeriods: Boolean(data.course.gradingPeriodSettings.displayTotalsForAllPeriods),
                }
              : undefined
          }
          studentGroupAssignments={data.groupAssignments || []}
          studentDiscussions={[]}
          gradebookData={{ grades }}
          submissionMap={submissionMap}
          studentSubmissions={data.submissions || []}
          studentTotalGrade={data.summary?.currentPercent ?? null}
          studentLetterGrade={data.summary?.letterGrade ?? null}
          studentFinalGrade={data.summary?.finalPercent ?? null}
          studentFinalLetterGrade={data.summary?.finalLetterGrade ?? null}
          studentGradingPeriodBreakdown={data.summary?.gradingPeriodBreakdown ?? null}
          studentGradeSummaryReady
          resolvedGradingPolicy={data.policy}
          openItems={false}
        />
      </div>
    </div>
  );
}

export default StudentCourseGradesPanel;
