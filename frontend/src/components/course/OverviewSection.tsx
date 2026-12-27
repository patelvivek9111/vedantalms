import React, { useState, useEffect } from 'react';
import { getMemoryAuthToken } from '../../utils/authToken';
import { useNavigate } from 'react-router-dom';
import { Eye, Gamepad2, Layout, Lock, Settings, Unlock } from 'lucide-react';
import LatestAnnouncements from '../announcements/LatestAnnouncements';
import ConfirmationModal from '../common/ConfirmationModal';
import CourseEnrollmentQrCard from './CourseEnrollmentQrCard';
import { useCourse } from '../../contexts/CourseContext';
import { toast } from 'react-toastify';
import { fetchGradebookColumnItems } from '../../utils/fetchGradebookColumnItems';
import { ms } from '../../styles/ms';
import { usePhoneDevice } from '../../utils/adminPhoneAccess';

interface OverviewSectionProps {
  course: any;
  modules: any[];
  isInstructor: boolean;
  isAdmin: boolean;
  publishError: string | null;
  publishingCourse: boolean;
  handleToggleCoursePublish: () => void;
  courseId: string;
  setShowOverviewConfigModal: (show: boolean) => void;
  setShowSidebarConfigModal: (show: boolean) => void;
  setActiveSection: (section: string) => void;
  showViewAsStudent?: boolean;
  enteringStudentView?: boolean;
  onEnterStudentView?: () => void;
}

const actionButton = `${ms.btnSecondary} gap-2 !px-4 !py-2.5`;

const OverviewSection: React.FC<OverviewSectionProps> = ({
  course,
  modules,
  isInstructor,
  isAdmin,
  publishError,
  publishingCourse,
  handleToggleCoursePublish,
  courseId,
  setShowOverviewConfigModal,
  setShowSidebarConfigModal,
  setActiveSection,
  showViewAsStudent = false,
  enteringStudentView = false,
  onEnterStudentView,
}) => {
  const navigate = useNavigate();
  const isPhone = usePhoneDevice();
  const { deleteCourse } = useCourse();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [gradebookAssignmentCount, setGradebookAssignmentCount] = useState<number | 'loading'>(
    'loading'
  );

  useEffect(() => {
    if (!isInstructor && !isAdmin) return;
    let cancelled = false;
    const run = async () => {
      setGradebookAssignmentCount('loading');
      try {
        const token = getMemoryAuthToken();
        const fallback = modules.reduce((acc, m) => acc + (m.assignments?.length || 0), 0);
        if (!token || !course?._id) {
          if (!cancelled) setGradebookAssignmentCount(fallback);
          return;
        }
        const items = await fetchGradebookColumnItems(course._id, modules, token);
        if (!cancelled) setGradebookAssignmentCount(items.length);
      } catch {
        if (!cancelled) {
          setGradebookAssignmentCount(
            modules.reduce((acc, m) => acc + (m.assignments?.length || 0), 0)
          );
        }
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [isInstructor, isAdmin, course?._id, modules]);

  const handleDeleteCourse = async () => {
    setIsDeleting(true);
    try {
      await deleteCourse(courseId);
      toast.success('Course deleted successfully');
      setShowDeleteConfirm(false);
      navigate('/courses');
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Failed to delete course');
    } finally {
      setIsDeleting(false);
    }
  };

  const heading = course.catalog?.courseCode || course.title;
  const courseTitle = course.title && course.title !== heading ? course.title : null;
  const instructorName = [course.instructor?.firstName, course.instructor?.lastName].filter(Boolean).join(' ');
  const canManage = isInstructor || isAdmin;

  const facts = [
    { label: 'Students', value: course.students?.length || 0, to: `/courses/${courseId}/students` },
    { label: 'Modules', value: modules.length, to: `/courses/${courseId}/modules` },
    {
      label: 'Assignments',
      value: gradebookAssignmentCount,
      to: isPhone ? `/courses/${courseId}/assignments` : `/courses/${courseId}/gradebook`,
    },
  ];

  return (
    <div className="space-y-8">
      {canManage && publishError && (
        <p role="alert" className="text-[16px] leading-snug text-red-700 dark:text-red-300">
          {publishError}
        </p>
      )}

      <header className="flex flex-col gap-5 border-b border-ms-line pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="ms-display text-[32px] sm:text-[40px]">{heading}</h1>
          {courseTitle && <p className="mt-2 text-[18px] leading-snug text-ms-ink">{courseTitle}</p>}
          <p className="mt-2 text-[16px] text-ms-muted">
            {instructorName ? `Instructor ${instructorName}` : 'No instructor listed'}
          </p>
          {canManage && !course.published && (
            <p className="mt-2 text-[16px] text-ms-muted">Not published. Students cannot open this course yet.</p>
          )}
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleToggleCoursePublish}
              disabled={publishingCourse}
              className={`${actionButton} ${course.published ? 'text-red-700 dark:text-red-300' : ''}`}
            >
              {course.published ? <Unlock className="h-4 w-4" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
              {publishingCourse ? 'Updating...' : course.published ? 'Unpublish' : 'Publish'}
            </button>
            {showViewAsStudent && onEnterStudentView ? (
              <button
                type="button"
                data-testid="view-as-student"
                onClick={onEnterStudentView}
                disabled={enteringStudentView}
                className={actionButton}
              >
                <Eye className="h-4 w-4" aria-hidden />
                {enteringStudentView ? 'Entering…' : 'Student View'}
              </button>
            ) : null}
            {!isPhone && (
            <button type="button" onClick={() => navigate(`/courses/${course._id}/edit`)} className={actionButton}>
              Edit Course
            </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className={`${ms.btnPrimary} !bg-red-700 !px-4 !py-2.5 !text-white hover:!bg-red-800`}
              >
                Delete Course
              </button>
            )}
          </div>
        )}
      </header>

      {canManage && (
        <dl className="grid grid-cols-3 divide-x divide-ms-line border-y border-ms-line">
          {facts.map((fact) => (
            <div key={fact.label} className="px-3 py-4 sm:px-5">
              <dt>
                <button
                  type="button"
                  onClick={() => navigate(fact.to)}
                  className="p-0 text-[15px] text-ms-muted hover:text-ms-ink"
                >
                  {fact.label}
                </button>
              </dt>
              <dd className="ms-display mt-1 text-[32px] tabular-nums sm:text-[36px]">
                {fact.value === 'loading' ? (
                  <span className="text-ms-muted" aria-busy="true" aria-label="Loading assignment count">
                    …
                  </span>
                ) : (
                  fact.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {canManage && (
        <section>
          <h2 className="mb-3 text-[21px] font-semibold">Quick actions</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {!isPhone && (
            <button type="button" className={`${ms.btnPrimary} w-full !px-4 !py-2.5`} onClick={() => navigate(`/courses/${courseId}/modules`)}>
              Create Module
            </button>
            )}
            <button type="button" className={`${actionButton} w-full`} onClick={() => navigate(`/courses/${courseId}/students`)}>
              Manage Students
            </button>
            {!isPhone && (
            <button type="button" className={`${actionButton} w-full`} onClick={() => navigate(`/courses/${courseId}/gradebook`)}>
              View Gradebook
            </button>
            )}
            <button type="button" className={`${actionButton} w-full`} onClick={() => setShowOverviewConfigModal(true)}>
              <Settings className="h-4 w-4" aria-hidden />
              Configure Overview
            </button>
            <button type="button" className={`${actionButton} w-full`} onClick={() => setShowSidebarConfigModal(true)}>
              <Layout className="h-4 w-4" aria-hidden />
              Customize Sidebar
            </button>
            {!isPhone && (
            <button type="button" className={`${actionButton} w-full`} onClick={() => setActiveSection('quizwave')}>
              <Gamepad2 className="h-4 w-4" aria-hidden />
              QuizWave
            </button>
            )}
          </div>
        </section>
      )}

      {canManage && <CourseEnrollmentQrCard courseId={courseId} />}

      {!canManage && (
        <section>
          <h2 className="mb-3 text-[21px] font-semibold">Quick actions</h2>
          <button type="button" className={`${ms.btnPrimary} gap-2 !px-4 !py-2.5`} onClick={() => setActiveSection('quizwave')}>
            <Gamepad2 className="h-4 w-4" aria-hidden />
            Join QuizWave
          </button>
        </section>
      )}

      {!canManage && course.overviewConfig?.showLatestAnnouncements && (
        <LatestAnnouncements
          courseId={course._id}
          numberOfAnnouncements={course.overviewConfig.numberOfAnnouncements || 3}
        />
      )}

      <ConfirmationModal
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={handleDeleteCourse}
        title="Delete Course"
        message={`Are you sure you want to delete "${course.catalog?.courseCode || course.title}"? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
};

export default OverviewSection;
