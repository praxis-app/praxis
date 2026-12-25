import { api } from '@/client/api-client';
import { useQuery } from '@tanstack/react-query';

export const useSsoStatusQuery = ({ enabled = true } = {}) =>
  useQuery({
    queryKey: ['auth', 'sso'],
    queryFn: api.getSsoStatus,
    staleTime: Infinity,
    // Without an invite, the signup page waits for this and then shows a nav that
    // uses it too, so starting over on mount would loop after a failed check
    retryOnMount: false,
    enabled,
  });
