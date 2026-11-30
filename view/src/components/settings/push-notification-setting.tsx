import { api } from '@/client/api-client';
import { Switch } from '@/components/ui/switch';
import { handleError } from '@/lib/error.utils';
import {
  disablePush,
  enablePush,
  hasPushSubscription,
  isPushSupported,
} from '@/lib/pwa.utils';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

export const PushNotificationSetting = () => {
  const [isEnabled, setIsEnabled] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [permission, setPermission] = useState(() =>
    isPushSupported() ? Notification.permission : 'denied',
  );

  const { t } = useTranslation();

  const { data } = useQuery({
    queryKey: ['push', 'public-key'],
    queryFn: api.getPushPublicKey,
    enabled: isPushSupported(),
    staleTime: Infinity,
  });

  const publicKey = data?.publicKey;
  const isBlocked = permission === 'denied';

  useEffect(() => {
    if (!isPushSupported()) {
      return;
    }
    hasPushSubscription()
      .then(setIsEnabled)
      .catch(() => setIsEnabled(false));
  }, []);

  if (!isPushSupported() || !publicKey) {
    return null;
  }

  const handleCheckedChange = async (checked: boolean) => {
    setIsPending(true);
    try {
      if (checked) {
        setIsEnabled(await enablePush(publicKey));
      } else {
        await disablePush();
        setIsEnabled(false);
      }
    } catch (error) {
      handleError(error as Error);
    } finally {
      setPermission(Notification.permission);
      setIsPending(false);
    }
  };

  return (
    <div className="flex flex-row items-center justify-between border-b py-6 first:pt-1">
      <div className="space-y-0.5 pr-4">
        <p className="text-sm font-medium">
          {t('settings.names.pushNotifications')}
        </p>
        <p className="text-muted-foreground text-sm">
          {isBlocked
            ? t('settings.descriptions.pushNotificationsBlocked')
            : t('settings.descriptions.pushNotifications')}
        </p>
      </div>
      <Switch
        checked={isEnabled}
        onCheckedChange={handleCheckedChange}
        disabled={isPending || isBlocked}
        aria-label={t('settings.names.pushNotifications')}
      />
    </div>
  );
};
