import { Button } from '@/components/ui/button';
import { useInstallPrompt } from '@/hooks/use-install-prompt';
import { useTranslation } from 'react-i18next';

export const InstallAppSetting = () => {
  const { canPromptInstall, showIosHint, promptInstall } = useInstallPrompt();
  const { t } = useTranslation();

  return (
    <div className="flex flex-row items-center justify-between gap-4 py-6 first:pt-1 last:pb-1">
      <div className="space-y-0.5">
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
