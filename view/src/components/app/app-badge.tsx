import { api } from '@/client/api-client';
import { useAuthData } from '@/hooks/use-auth-data';
import { getTotalUnreadNotificationCountQueryKey } from '@/hooks/use-notifications';
import { PUSH_RECEIVED_MESSAGE } from '@/lib/push-notification.utils';
import { setAppBadge } from '@/lib/pwa.utils';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

export const AppBadge = () => {
  const { isRegistered, me } = useAuthData();
  const queryClient = useQueryClient();

  const enabled = isRegistered && !!me;
  const queryKey = getTotalUnreadNotificationCountQueryKey(me?.id);

  const { data } = useQuery({
    queryKey,
    queryFn: api.getTotalUnreadNotificationCount,
    enabled,
  });

  const unreadCount = enabled ? (data?.unreadCount ?? 0) : 0;

  useEffect(() => {
    setAppBadge(unreadCount);
  }, [unreadCount]);

  useEffect(() => {
    const serviceWorker = navigator.serviceWorker;
    if (!serviceWorker || !me?.id) {
      return;
    }
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type !== PUSH_RECEIVED_MESSAGE) {
        return;
      }
      void queryClient.invalidateQueries({
        queryKey: getTotalUnreadNotificationCountQueryKey(me.id),
        exact: true,
      });
    };
    serviceWorker.addEventListener('message', handleMessage);
    return () => serviceWorker.removeEventListener('message', handleMessage);
  }, [me?.id, queryClient]);

  return null;
};
