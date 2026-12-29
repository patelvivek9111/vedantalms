import React from 'react';
import { Navigate } from 'react-router-dom';
import { useCollegeAcademics } from '../../hooks/useCollegeAcademics';

/** Keeps university pages out of schools that do not use them. */
export function CollegeOnly({ children }: { children: React.ReactNode }) {
  const on = useCollegeAcademics();
  if (on === null) return null;
  return on ? <>{children}</> : <Navigate to="/dashboard" replace />;
}
