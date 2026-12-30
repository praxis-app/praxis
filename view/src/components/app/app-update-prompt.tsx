import { useAppUpdate } from '@/hooks/use-app-update';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { LuRefreshCw } from 'react-icons/lu';
import { toast } from 'sonner';

const APP_UPDATE_TOAST_ID = 'app-update';

export const AppUpdatePrompt = () => {
  const { isUpdateWaiting, applyAppUpdate } = useAppUpdate();
  const { t } = useTranslation();

  useEffect(() => {
    if (!isUpdateWaiting) {
      toast.dismiss(APP_UPDATE_TOAST_ID);
      return;
    }
    toast(t('prompts.updateAvailable'), {
      id: APP_UPDATE_TOAST_ID,
      description: t('prompts.updateAvailableDescription'),
      icon: <LuRefreshCw className="text-muted-foreground size-4" />,
      duration: Infinity,
      classNames: {
        title: 'font-medium',
        description: 'text-muted-foreground!',
        actionButton: 'self-center!',
      },
      action: {
        label: t('actions.update'),
        onClick: () => void applyAppUpdate(),
      },
    });
  }, [applyAppUpdate, isUpdateWaiting, t]);

  return null;
};
