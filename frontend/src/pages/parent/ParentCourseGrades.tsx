import React, { useCallback } from 'react';
import StudentCourseGradesPanel from '../../components/grades/StudentCourseGradesPanel';
import { parentApi } from './parentApi';

/** The same My Grades page the student opens, for one of their courses. */
export function ParentCourseGrades({ studentId, courseId, onBack }: { studentId: string; courseId: string; onBack: () => void }) {
  const load = useCallback(() => parentApi.courseGrades(studentId, courseId), [studentId, courseId]);
  return <StudentCourseGradesPanel load={load} onBack={onBack} />;
}
