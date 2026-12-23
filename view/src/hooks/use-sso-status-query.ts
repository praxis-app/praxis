import { api } from '@/client/api-client';
import { useQuery } from '@tanstack/react-query';

export const useSsoStatusQuery = ({ enabled = true } = {}) =>
  useQuery({
    queryKey: ['auth', 'sso'],
    queryFn: api.getSsoStatus,
    staleTime: Infinity,
    // The signup page waits for this before it shows a form that uses it too, so
    // starting over on mount would hide that form again after a failed check
    retryOnMount: false,
    enabled,
  });
