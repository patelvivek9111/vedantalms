import { useCallback, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAuth } from '../contexts/AuthContext';
import {
  resolveStudentViewTarget,
  type StudentViewCourseLike,
} from '../features/studentView/studentViewTarget';
import api from '../services/api';
import { enterStudentView } from '../services/studentViewApi';
import { setMemoryAuthToken } from '../utils/authToken';

/** Enter Student View and stay on the page the teacher was looking at. */
export function useEnterStudentView(courseId: string | undefined, course: StudentViewCourseLike) {
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [entering, setEntering] = useState(false);

  const enter = useCallback(async () => {
    if (!courseId || entering) return;
    setEntering(true);
    try {
      const target = resolveStudentViewTarget(pathname, courseId, course);
      const { token } = await enterStudentView(courseId);
      setMemoryAuthToken(token);
      // Asked as the Test Student, so drafts and locked items answer the way they do for a student.
      const canOpen = target.checkUrl
        ? await api.get(target.checkUrl).then(() => true, () => false)
        : true;
      await loginWithToken(token);
      toast.success('Entered Student View');
      navigate(canOpen ? target.path : target.fallbackPath, { replace: true });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to enter Student View');
    } finally {
      setEntering(false);
    }
  }, [courseId, course, entering, loginWithToken, navigate, pathname]);

  return { entering, enter };
}
