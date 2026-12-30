import { api } from '@/client/api-client';
import {
  disablePush,
  enablePush,
  getPushSubscriptionState,
  isPushSupported,
} from '@/lib/pwa.utils';
import { useQuery, useQueryClient } from '@tanstack/react-query';

const pushKey = ['push', 'subscription'] as const;

export const usePushNotifications = () => {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: pushKey,
    queryFn: async () => {
      const { publicKey } = await api.getPushPublicKey();
      return publicKey ? getPushSubscriptionState(publicKey) : null;
    },
    enabled: isPushSupported(),
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  });

  const setPushEnabled = async (enabled: boolean) => {
    let subscribed = false;
    if (enabled) {
      subscribed = await enablePush();
    } else {
      await disablePush();
    }
    await queryClient.cancelQueries({ queryKey: pushKey });
    queryClient.setQueryData(pushKey, subscribed ? 'enabled' : 'off');
    return subscribed;
  };

  return {
    isAvailable: data != null,
    isBlocked: !isPushSupported() || Notification.permission === 'denied',
    isSubscribed: data === 'enabled',
    needsResubscription: data === 'keyChanged',
    setPushEnabled,
  };
};
