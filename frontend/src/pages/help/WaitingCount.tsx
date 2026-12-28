import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavCountBadge } from '../../components/common/NavCountBadge';
import { useAuth } from '../../contexts/AuthContext';
import { helpApi } from './helpApi';

export const canUseDesk = (role: string | undefined) => ['admin', 'registrar', 'platform_admin'].includes(String(role));

/** Everything that changes how many requests are waiting refreshes this. */
export const WAITING_KEY = ['help-desk-waiting'];

function Count({ userId, show }: { userId: string; show: (count: number) => React.ReactNode }) {
  const { data = 0 } = useQuery({
    queryKey: [...WAITING_KEY, userId],
    queryFn: async () => (await helpApi.deskWaiting()).open,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
    retry: false,
  });
  if (!(data > 0)) return null;
  return (
    <>
      {show(data)}
      <span className="sr-only">
        , {data} {data === 1 ? 'request' : 'requests'} waiting
      </span>
    </>
  );
}

/**
 * How many help requests the signed-in person's desk still has to answer. Shows nothing for people
 * without a desk, and nothing when none are waiting.
 */
export function WaitingCount({ show }: { show: (count: number) => React.ReactNode }) {
  const { user } = useAuth();
  return user && canUseDesk(user.role) ? <Count userId={user._id} show={show} /> : null;
}

/** The number on a menu icon. Its parent must be `relative`. */
export const WaitingBadge = ({ variant }: { variant: 'sidebar' | 'light' }) => (
  <WaitingCount show={(count) => <NavCountBadge count={count} variant={variant} />} />
);
