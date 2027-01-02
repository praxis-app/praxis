import { api } from '@/client/api-client';
import { ChannelSkeleton } from '@/components/channels/channel-skeleton';
import {
  LocalStorageKeys,
  NavigationPaths,
  SessionStorageKeys,
} from '@/constants/shared.constants';
import {
  getAccountRevokedNotice,
  isAccountRevokedError,
} from '@/lib/auth-error.utils';
import { handleError } from '@/lib/error.utils';
import { getPostLoginPath } from '@/lib/invite.utils';
import { useAuthStore } from '@/store/auth.store';
import { useNoticesStore } from '@/store/notices.store';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

/** Where the SSO provider sends people back to finish logging in */
export const SsoCallbackPage = () => {
  const { inviteToken, setIsLoggedIn, setAccessToken } = useAuthStore();
  const { addNotice } = useNoticesStore();

  // The provider's code works once, so it must be sent only once
  const isStartedRef = useRef(false);

  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutate: completeSso } = useMutation({
    mutationFn: api.completeSso,
    onSuccess({ access_token, isNewUser, suggestedName }) {
      localStorage.setItem(LocalStorageKeys.AccessToken, access_token);
      setAccessToken(access_token);
      // Drops the anonymous user that this login may have replaced
      queryClient.resetQueries({ queryKey: ['me'] });
      if (isNewUser) {
        navigate(NavigationPaths.ChooseUsername, {
          replace: true,
          state: { suggestedName },
        });
      } else {
        navigate(getPostLoginPath(inviteToken), { replace: true });
      }
      setIsLoggedIn(true);
    },
    onError(error: Error) {
      if (isAccountRevokedError(error)) {
        addNotice(getAccountRevokedNotice(error));
      } else {
        handleError(error);
      }
      navigate(NavigationPaths.Login, { replace: true });
    },
  });

  useEffect(() => {
    if (isStartedRef.current) {
      return;
    }
    isStartedRef.current = true;

    const flowToken = sessionStorage.getItem(SessionStorageKeys.SsoFlowToken);
    sessionStorage.removeItem(SessionStorageKeys.SsoFlowToken);
    const code = searchParams.get('code');
    const state = searchParams.get('state');

    if (!flowToken || !code || !state) {
      navigate(NavigationPaths.Login, { replace: true });
      // The toaster of a freshly loaded page isn't listening yet
      setTimeout(() => toast(t('auth.errors.ssoFailed')));
      return;
    }
    completeSso({ code, state, flowToken });
  }, [completeSso, navigate, searchParams, t]);

  return <ChannelSkeleton />;
};
