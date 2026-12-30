import { useEffect, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { LuWifiOff } from 'react-icons/lu';
import { toast } from 'sonner';

const OFFLINE_TOAST_ID = 'offline';

const subscribeToOnlineStatus = (onChange: () => void) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};

const getIsOnline = () => navigator.onLine;

export const OfflinePrompt = () => {
  const isOnline = useSyncExternalStore(subscribeToOnlineStatus, getIsOnline);
  const { t } = useTranslation();

  useEffect(() => {
    if (isOnline) {
      toast.dismiss(OFFLINE_TOAST_ID);
      return;
    }
    toast(t('prompts.offline'), {
      id: OFFLINE_TOAST_ID,
      description: t('prompts.offlineDescription'),
      icon: <LuWifiOff className="text-muted-foreground size-4" />,
      duration: Infinity,
      classNames: {
        title: 'font-medium',
        description: 'text-muted-foreground!',
      },
    });
  }, [isOnline, t]);

  return null;
};
