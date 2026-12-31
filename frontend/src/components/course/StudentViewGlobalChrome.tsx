import React, { useCallback, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAuth } from '../../contexts/AuthContext';
import { isStudentViewUiEnabled } from '../../features/studentView/flags';
import { resolveLeaveStudentViewPath } from '../../features/studentView/studentViewTarget';
import { leaveStudentView, resetTestStudent } from '../../services/studentViewApi';
import { setMemoryAuthToken } from '../../utils/authToken';
import ConfirmationModal from '../common/ConfirmationModal';
import StudentViewBanner from './StudentViewBanner';

/**
 * App-wide Student View chrome so the banner stays visible on nested routes
 * (assignment view, pages, threads, etc.), not only inside CourseDetail.
 */
const StudentViewGlobalChrome: React.FC = () => {
  const { user, loginWithToken } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [leaving, setLeaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const courseId = user?.studentView?.courseId
    ? String(user.studentView.courseId)
    : '';
  const visible = Boolean(
    isStudentViewUiEnabled() &&
      user?.isTestStudent &&
      courseId
  );

  const handleLeave = useCallback(async () => {
    if (!courseId || leaving) return;
    setLeaving(true);
    try {
      const data = await leaveStudentView(courseId);
      // Swap Bearer immediately so in-flight/follow-up calls do not keep using the
      // closed Student View JWT (auth middleware 401s inactive SV sessions).
      if (data?.token) {
        setMemoryAuthToken(data.token);
      }
      await loginWithToken(data.token);
      toast.success('Left Student View');
      navigate(resolveLeaveStudentViewPath(pathname, courseId), { replace: true });
    } catch (err: any) {
      const message =
        err?.response?.data?.message || err?.message || 'Failed to leave Student View';
      toast.error(message);
    } finally {
      setLeaving(false);
    }
  }, [courseId, leaving, loginWithToken, navigate, pathname]);

  const handleConfirmReset = useCallback(async () => {
    if (!courseId || resetting) return;
    setResetting(true);
    try {
      const data = await resetTestStudent(courseId);
      const wipedCount = Object.values(data.wiped || {}).reduce(
        (sum, n) => sum + (Number(n) || 0),
        0
      );
      toast.success(
        wipedCount > 0
          ? 'Test Student history reset for this course'
          : 'Test Student history was already empty'
      );
      setShowResetConfirm(false);
    } catch (err: any) {
      const message =
        err?.response?.data?.message || err?.message || 'Failed to reset Test Student';
      toast.error(message);
    } finally {
      setResetting(false);
    }
  }, [courseId, resetting]);

  if (!visible) return null;

  return (
    <>
      <StudentViewBanner
        visible
        leaving={leaving}
        resetting={resetting}
        onLeave={handleLeave}
        onReset={() => setShowResetConfirm(true)}
      />
      <ConfirmationModal
        isOpen={showResetConfirm}
        onClose={() => {
          if (!resetting) setShowResetConfirm(false);
        }}
        onConfirm={handleConfirmReset}
        title="Reset Test Student?"
        message="This permanently deletes the Test Student’s activity for this course — submissions, quiz attempts, grades, discussion posts, poll votes, attendance, and QuizWave participation. Course content and real student data are not affected. This cannot be undone."
        confirmText="Reset Student View"
        cancelText="Cancel"
        variant="danger"
        isLoading={resetting}
      />
    </>
  );
};

export default StudentViewGlobalChrome;
