import { api } from '@/client/api-client';
import { Button } from '@/components/ui/button';
import { SessionStorageKeys } from '@/constants/shared.constants';
import { useSsoStatusQuery } from '@/hooks/use-sso-status-query';
import { handleError } from '@/lib/error.utils';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

export const SsoButton = () => {
  const { t } = useTranslation();

  const { data: ssoData } = useSsoStatusQuery();

  const { mutate: startSso, isPending } = useMutation({
    mutationFn: api.startSso,
    onSuccess({ authorizationUrl, flowToken }) {
      sessionStorage.setItem(SessionStorageKeys.SsoFlowToken, flowToken);
      window.location.assign(authorizationUrl);
    },
    onError(error: Error) {
      handleError(error);
    },
  });

  if (!ssoData?.enabled) {
    return null;
  }

  return (
    <Button
      variant="outline"
      className="mb-4 w-full"
      onClick={() => startSso()}
      disabled={isPending}
    >
      {t('auth.actions.continueWithSso')}
    </Button>
  );
};
