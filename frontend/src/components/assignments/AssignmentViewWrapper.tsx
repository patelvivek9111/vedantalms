import React, { useEffect, useState } from 'react';
import { withAuthCredentials } from '../../utils/authToken';
import { useParams, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import axios from 'axios';
import { API_URL } from '../../config';
import ViewAssignment from './ViewAssignment';
import Breadcrumb from '../common/Breadcrumb';
import CourseSidebar from '../course/CourseSidebar';
import StudentViewButton from '../course/StudentViewButton';
import { useSidebarConfig } from '../../hooks/useSidebarConfig';
import { prefetch } from '../../lib/prefetch';
import { courseIdOfAssignment } from '../../utils/assignmentCourse';
import { useCourseShellMobile } from '../../hooks/useCourseShellMobile';

const AssignmentViewWrapper: React.FC = () => {
  const { id: assignmentId } = useParams<{ id: string }>();
  const location = useLocation();
  const { user } = useAuth();
  const [course, setCourse] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const isMobileDevice = useCourseShellMobile();

  const { filteredNavigationItems } = useSidebarConfig({ course, user });

  useEffect(() => {
    const fetchCourseData = async () => {
      if (!assignmentId) return;
      if (user?.role === 'student') prefetch(`/submissions/student/${assignmentId}`);

      try {
        const authConfig = withAuthCredentials();
        const assignmentRes = await axios.get(`${API_URL}/api/assignments/${assignmentId}`, authConfig);

        if (assignmentRes.data) {
          const assignment = assignmentRes.data;
          const resolvedCourseId = await courseIdOfAssignment(assignment, authConfig);

          if (resolvedCourseId) {
            const courseRes = await axios.get(`${API_URL}/api/courses/${resolvedCourseId}`, authConfig);
            if (courseRes.data.success) {
              setCourse(courseRes.data.data);
            }
          }
        }
      } catch (err) {
        /* ignore */
      } finally {
        setLoading(false);
      }
    };

    fetchCourseData();
  }, [assignmentId, user?.role]);

  if (loading) {
    return (
      <div className="flex h-32 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-slate-700 dark:text-slate-300">Could not load this assignment.</p>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          The course for this assignment could not be found.
        </p>
        <button
          type="button"
          onClick={() => window.history.back()}
          className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
        >
          Go back
        </button>
      </div>
    );
  }

  const cid = course._id;
  const courseLabel = course.catalog?.courseCode || course.title || 'Course';

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950">
      <div className="sticky top-0 z-[35] mx-auto hidden w-full max-w-7xl bg-slate-50 px-4 pt-2 dark:bg-slate-950 lg:block print:hidden">
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <Breadcrumb
              className="mb-0"
              items={[
                { label: 'Dashboard', path: '/dashboard' },
                { label: 'Courses', path: '/courses' },
                { label: courseLabel, path: `/courses/${cid}` },
                { label: 'Assignments', path: `/courses/${cid}/assignments` },
                { label: 'View Assignment', path: location.pathname },
              ]}
            />
            <StudentViewButton course={course} />
          </div>
          <div className="h-px w-full shrink-0 bg-gray-200 dark:bg-gray-700" aria-hidden />
          <div className="h-3 shrink-0" aria-hidden />
        </div>
      </div>

      <div
        className={`flex w-full items-start lg:mx-auto lg:max-w-7xl print:block ${isMobileDevice ? 'flex-col' : 'flex-row'}`}
      >
        {isMobileMenuOpen && isMobileDevice && (
          <div
            className="print:hidden fixed inset-0 z-[90] bg-black bg-opacity-50 lg:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
            style={{ touchAction: 'none', pointerEvents: 'auto' }}
          />
        )}

        <CourseSidebar
          className="print:hidden"
          isMobileDevice={isMobileDevice}
          isMobileMenuOpen={isMobileMenuOpen}
          setIsMobileMenuOpen={setIsMobileMenuOpen}
          filteredNavigationItems={filteredNavigationItems}
          activeSection="assignments"
          courseId={cid}
        />

        <div
          className={`min-w-0 w-full flex-1 overflow-visible print:pt-0 lg:overflow-auto ${isMobileMenuOpen && isMobileDevice ? 'overflow-hidden lg:overflow-auto' : ''}`}
        >
          {/* Flush to course sidebar gutter — avoid container/mx-auto which leaves a dead gap */}
          <div className="w-full px-3 pb-6 pt-2 sm:px-0 sm:pr-4 print:px-0 print:py-0 lg:pt-0">
            <ViewAssignment courseId={cid} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AssignmentViewWrapper;
