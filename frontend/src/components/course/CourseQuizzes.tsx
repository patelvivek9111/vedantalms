import React from 'react';
import { useNavigate } from 'react-router-dom';
import AssignmentList from '../assignments/AssignmentList';
import { SectionDividerHeading } from '../common/SectionDividerHeading';
import { usePhoneDevice } from '../../utils/adminPhoneAccess';

interface CourseQuizzesProps {
  course: {
    _id: string;
    title: string;
  };
  modules: Array<{
    _id: string;
    assignments?: any[];
  }>;
  groupAssignments: any[];
  discussionsLoading: boolean;
  user: {
    _id: string;
    role: string;
  };
  studentSubmissions: any[];
  submissionMap: Record<string, any>;
  isInstructor: boolean;
  isAdmin: boolean;
}

const CourseQuizzes: React.FC<CourseQuizzesProps> = ({
  course,
  modules,
  groupAssignments,
  discussionsLoading,
  user,
  studentSubmissions,
  submissionMap,
  isInstructor,
  isAdmin,
}) => {
  const navigate = useNavigate();
  const isPhone = usePhoneDevice();

  // Gather all assignments and filter for graded quizzes (isGradedQuiz === true)
  const allAssignmentsForQuizzes = modules.flatMap((module: any) => module.assignments || []);
  const allGroupAssignmentsForQuizzes = groupAssignments.map((a: any) => ({
    ...a,
    isGroupAssignment: true,
    totalPoints: a.totalPoints || (Array.isArray(a.questions) ? a.questions.reduce((sum: number, q: any) => sum + (q.points || 0), 0) : 0),
  }));
  
  // Combine all assignments and filter for graded quizzes
  const allItemsForQuizzes = [
    ...allAssignmentsForQuizzes,
    ...allGroupAssignmentsForQuizzes,
  ];
  
  const quizzesList = allItemsForQuizzes.filter((item: any) => item.isGradedQuiz === true);
  
  // Deduplicate quizzes by ID
  const seenQuizIds = new Set<string>();
  const deduplicatedQuizzes = quizzesList.filter((item: any) => {
    const id = item._id;
    if (seenQuizIds.has(id)) {
      return false;
    }
    seenQuizIds.add(id);
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {(isInstructor || isAdmin) && !isPhone && (
          modules.length > 0 ? (
            <button
              onClick={() => navigate(`/modules/${modules[0]._id}/assignments/create?isGradedQuiz=true`)}
              className="shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
            >
              Create Quiz
            </button>
          ) : (
            <div className="text-sm text-gray-500 dark:text-gray-400">Create a module first to add quizzes</div>
          )
        )}
      </div>
      {discussionsLoading ? (
        <div className="py-8 text-center text-gray-500 dark:text-gray-400">Loading quizzes...</div>
      ) : modules.length > 0 ? (
        <section aria-labelledby="quizzes-heading">
          <SectionDividerHeading id="quizzes-heading">Quizzes</SectionDividerHeading>
          <AssignmentList
            assignments={deduplicatedQuizzes}
            userRole={user?.role}
            studentSubmissions={user?.role === 'student' ? studentSubmissions : undefined}
            studentId={user?._id}
            submissionMap={user?.role === 'student' ? submissionMap : undefined}
            courseId={course?._id}
            isQuizzesView={true}
          />
        </section>
      ) : (
        <div className="py-8 text-center text-gray-500 dark:text-gray-400">No modules available. Please create a module to add quizzes.</div>
      )}
    </div>
  );
};

export default CourseQuizzes;










