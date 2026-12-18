import { Button } from '@/components/ui/button';
import { resetApp } from '@/lib/pwa.utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export const ResetAppSetting = () => {
  const [isResetting, setIsResetting] = useState(false);
  const { t } = useTranslation();

  const handleReset = () => {
    setIsResetting(true);
    void resetApp().catch(() => setIsResetting(false));
  };

  return (
    <div className="flex flex-row items-center justify-between gap-4 py-6 first:pt-1 last:pb-1">
      <div className="space-y-0.5">
        <p className="text-sm font-medium">{t('settings.names.resetApp')}</p>
        <p className="text-muted-foreground text-sm">
          {t('settings.descriptions.resetApp')}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={handleReset}
        disabled={isResetting}
      >
        {t('actions.reset')}
      </Button>
    </div>
  );
};
