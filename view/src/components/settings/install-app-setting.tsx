import { Button } from '@/components/ui/button';
import { useInstallPrompt } from '@/hooks/use-install-prompt';
import { isIos, isStandalone } from '@/lib/pwa.utils';
import { useTranslation } from 'react-i18next';

export const InstallAppSetting = () => {
  const { canPromptInstall, promptInstall } = useInstallPrompt();
  const { t } = useTranslation();

  const showIosHint = !canPromptInstall && isIos();

  if (isStandalone() || (!canPromptInstall && !showIosHint)) {
    return null;
  }

  return (
    <div className="flex flex-row items-center justify-between border-b py-6 first:pt-1">
      <div className="space-y-0.5 pr-4">
        <p className="text-sm font-medium">{t('settings.names.installApp')}</p>
        <p className="text-muted-foreground text-sm">
          {showIosHint
            ? t('settings.descriptions.installAppIos')
            : t('settings.descriptions.installApp')}
        </p>
      </div>
      {canPromptInstall && (
        <Button type="button" variant="outline" onClick={promptInstall}>
          {t('actions.install')}
        </Button>
      )}
    </div>
  );
};
