import { useEffect } from 'react';
import { getMemoryAuthToken, authFetchInit } from '../utils/authToken';
import axios from 'axios';
import { API_URL } from '../config';

interface UseStudentSubmissionsProps {
  course: any;
  user: any;
  /** Opening Assignments or Grades asks again, to pick up new marks. */
  activeSection?: string;
  setStudentSubmissions: React.Dispatch<React.SetStateAction<any[]>>;
  setSubmissionMap: React.Dispatch<React.SetStateAction<{ [key: string]: string }>>;
  setGradebookData: React.Dispatch<React.SetStateAction<{
    students: any[];
    assignments: any[];
    grades: { [studentId: string]: { [assignmentId: string]: number | string } };
  }>>;
}

export const useStudentSubmissions = ({
  course,
  user,
  activeSection,
  setStudentSubmissions,
  setSubmissionMap,
  setGradebookData,
}: UseStudentSubmissionsProps) => {
  const studentId = user?._id;
  const isStudent = user?.role === 'student';
  const section = activeSection === 'assignments' || activeSection === 'grades' ? activeSection : '';
  useEffect(() => {
    if (!course?._id || !studentId || !isStudent) return;
    const fetchStudentSubmissions = async () => {
      try {
        const token = getMemoryAuthToken();
        const res = await axios.get(`${API_URL}/api/submissions/student/course/${course._id}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        // Build submissionMap and grades
        const newSubmissionMap: { [key: string]: string } = {};
        const newGrades: { [studentId: string]: { [assignmentId: string]: number | string } } = { [String(studentId)]: {} };
        const submissionsData = Array.isArray(res.data) ? res.data : [];
        setStudentSubmissions(submissionsData); // Save full submissions for use in table
        submissionsData.forEach((submission: any) => {
          if (submission.assignment && submission._id) {
            const assignmentId = String(submission.assignment._id || submission.assignment);
            const submissionStudentId = submission.student?._id || submission.student;
            // The course submissions endpoint already returns only this student's work,
            // including a group submission filed by a teammate. Group is often just an id,
            // so do not require populated members before showing the grade.
            const isOwnSubmission =
              submission.assignment.isGroupAssignment ||
              (submissionStudentId && String(submissionStudentId) === String(studentId));
            if (!isOwnSubmission) return;

            newSubmissionMap[`${String(studentId)}_${assignmentId}`] = submission._id;
            if (submission.assignment.isGroupAssignment && submission.useIndividualGrades && submission.memberGrades) {
              const memberGrade = submission.memberGrades.find((mg: any) => {
                const memberId = mg.student?._id || mg.student;
                return memberId && String(memberId) === String(studentId);
              });
              if (memberGrade && typeof memberGrade.grade === 'number') {
                newGrades[String(studentId)][assignmentId] = memberGrade.grade;
              } else if (typeof submission.grade === 'number') {
                newGrades[String(studentId)][assignmentId] = submission.grade;
              }
            } else if (typeof submission.grade === 'number') {
              newGrades[String(studentId)][assignmentId] = submission.grade;
            }
          }
        });
        setSubmissionMap(newSubmissionMap);
        setGradebookData((prev: any) => ({ ...prev, grades: newGrades }));
      } catch (err) {
        setSubmissionMap({});
        setGradebookData((prev: any) => ({ ...prev, grades: {} }));
        setStudentSubmissions([]);
      }
    };
    fetchStudentSubmissions();
  }, [course?._id, studentId, isStudent, section, setStudentSubmissions, setSubmissionMap, setGradebookData]);
};





