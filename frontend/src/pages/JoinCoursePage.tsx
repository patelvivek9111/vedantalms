import React from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import JoinCourseModal from '../components/course/JoinCourseModal';
import '../styles/msTheme.css';

const DASHBOARD_ROLES = new Set(['student', 'teacher', 'teaching_assistant']);

function joinQuery(searchParams: URLSearchParams) {
  const next = new URLSearchParams();
  next.set('join', '1');
  const token = searchParams.get('t');
  const code = searchParams.get('c');
  if (token) next.set('t', token);
  if (code) next.set('c', code);
  return next.toString();
}

/** QR links still use /join-course. Students and teachers join from a popup on the dashboard. */
const JoinCoursePage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  if (user && DASHBOARD_ROLES.has(user.role)) {
    return <Navigate to={`/dashboard?${joinQuery(searchParams)}`} replace />;
  }

  const credential = searchParams.get('t') || searchParams.get('c') || '';
  return (
    <div className="ms-theme ms-app min-h-screen bg-ms-page">
      <JoinCourseModal
        isOpen
        initialCredential={credential}
        onClose={() => navigate('/dashboard', { replace: true })}
      />
    </div>
  );
};

export default JoinCoursePage;
