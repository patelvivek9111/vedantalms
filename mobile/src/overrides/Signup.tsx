import React from 'react';
import { Navigate } from 'react-router-dom';

/** Schools give people their accounts, so the app has no sign-up. */
export function Signup() {
  return <Navigate to="/login" replace />;
}
