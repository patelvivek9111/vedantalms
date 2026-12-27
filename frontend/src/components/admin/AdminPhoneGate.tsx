import React from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useAdminPhoneDevice } from '../../utils/adminPhoneAccess';
import { isHelpPath } from '../../utils/loginRedirect';
import { AdminPhoneBlocked } from './AdminPhoneBlocked';

export function AdminPhoneGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const isPhone = useAdminPhoneDevice();
  const { pathname } = useLocation();

  if (user?.role === 'admin' && isPhone && !isHelpPath(pathname)) {
    return <AdminPhoneBlocked />;
  }

  return <>{children}</>;
}
