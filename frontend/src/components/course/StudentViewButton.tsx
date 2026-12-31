import React from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { isStudentViewUiEnabled } from '../../features/studentView/flags';
import {
  canManageStudentView,
  canShowViewAsStudentControl,
  isStudentViewActiveForCourse,
} from '../../features/studentView/studentViewUi';
import { useEnterStudentView } from '../../hooks/useEnterStudentView';
import { ms } from '../../styles/ms';
import '../../styles/msTheme.css';

/** "Student View" for the top bar of a single discussion, page or assignment. */
const StudentViewButton: React.FC<{ course: any }> = ({ course }) => {
  const { user } = useAuth();
  const { entering, enter } = useEnterStudentView(course?._id, course);
  const show = canShowViewAsStudentControl({
    flagEnabled: isStudentViewUiEnabled(),
    canManageCourse: canManageStudentView(user, course),
    isStudentViewActive: isStudentViewActiveForCourse(user, course?._id),
  });
  if (!show) return null;

  return (
    <span className="ms-theme">
      <button
        type="button"
        data-testid="view-as-student-chrome"
        onClick={enter}
        disabled={entering}
        className={`${ms.btnSecondary} !px-3 !py-2 text-[15px]`}
      >
        {entering ? 'Entering…' : 'Student View'}
      </button>
    </span>
  );
};

export default StudentViewButton;
