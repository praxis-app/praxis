import { api } from '@/client/api-client';
import { useQuery } from '@tanstack/react-query';

export const useSsoStatusQuery = ({ enabled = true } = {}) =>
  useQuery({
    queryKey: ['auth', 'sso'],
    queryFn: api.getSsoStatus,
    staleTime: Infinity,
    enabled,
  });
