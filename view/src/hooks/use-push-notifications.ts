import { api } from '@/client/api-client';
import {
  disablePush,
  enablePush,
  hasPushSubscription,
  isPushSupported,
} from '@/lib/pwa.utils';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

export const usePushNotifications = () => {
  const [isSubscribed, setIsSubscribed] = useState<boolean>();
  const [permission, setPermission] = useState(() =>
    isPushSupported() ? Notification.permission : 'denied',
  );

  const { data } = useQuery({
    queryKey: ['push', 'public-key'],
    queryFn: api.getPushPublicKey,
    enabled: isPushSupported(),
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!isPushSupported()) {
      return;
    }
    hasPushSubscription()
      .then(setIsSubscribed)
      .catch(() => setIsSubscribed(false));
  }, []);

  const publicKey = data?.publicKey;
  const isAvailable =
    isPushSupported() && !!publicKey && isSubscribed !== undefined;
  const isBlocked = permission === 'denied';

  const setPushEnabled = async (enabled: boolean) => {
    try {
      if (enabled && publicKey) {
        const subscribed = await enablePush(publicKey);
        setIsSubscribed(subscribed);
        return subscribed;
      }
      await disablePush();
      setIsSubscribed(false);
      return false;
    } finally {
      setPermission(Notification.permission);
    }
  };

  return {
    isAvailable,
    isBlocked,
    isSubscribed: !!isSubscribed,
    setPushEnabled,
  };
};
