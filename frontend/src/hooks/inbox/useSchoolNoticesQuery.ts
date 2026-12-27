import { useQuery } from '@tanstack/react-query';
import { canReadSchoolNotices, fetchSchoolNotices } from '../../services/schoolNotices';
import { inboxQueryKeys } from './inboxQueryKeys';
import { getInboxQueryPollMs } from './inboxPolling';

export function useSchoolNoticesQuery(userId?: string, role?: string, enabled = true) {
  return useQuery({
    queryKey: inboxQueryKeys.notices(userId),
    queryFn: fetchSchoolNotices,
    enabled: Boolean(userId) && canReadSchoolNotices(role) && enabled,
    refetchInterval: () => getInboxQueryPollMs(),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    staleTime: 10_000,
  });
}
