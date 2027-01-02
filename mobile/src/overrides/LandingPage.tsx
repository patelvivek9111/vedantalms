import React from 'react';
import { Navigate } from 'react-router-dom';
import { getStoredInstitutionCode } from '@web/utils/institutionSession';

/** The app has no marketing page: it opens on the school's sign-in, or on finding the school. */
export default function LandingPage() {
  return <Navigate to={getStoredInstitutionCode() ? '/login' : '/find-school'} replace />;
}
