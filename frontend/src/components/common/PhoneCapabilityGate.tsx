import React from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { usePhoneDevice } from '../../utils/adminPhoneAccess';
import { laptopOnlyBlock } from '../../utils/phoneCapability';
import { sessionHomePath } from '../../utils/loginRedirect';
import { ComputerRequired } from './ComputerRequired';

export function PhoneCapabilityGate({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const isPhone = usePhoneDevice();

  if (!user || !isPhone) return <>{children}</>;

  const block = laptopOnlyBlock(location.pathname, user.role);
  if (!block) return <>{children}</>;

  return (
    <ComputerRequired
      title={block.title}
      message={block.message}
      instead={block.instead}
      homePath={sessionHomePath(user.role)}
    />
  );
}
