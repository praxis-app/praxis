import { api } from '@/client/api-client';
import { NavigationPaths } from '@/constants/shared.constants';
import { useMeQuery } from '@/hooks/use-me-query';
import { useSsoStatusQuery } from '@/hooks/use-sso-status-query';
import { useAuthStore } from '@/store/auth.store';
import { useQuery } from '@tanstack/react-query';

interface UseAuthDataProps {
  isMeQueryEnabled?: boolean;
  isFirstUserQueryEnabled?: boolean;
}

export const useAuthData = ({
  isMeQueryEnabled = true,
  isFirstUserQueryEnabled = false,
}: UseAuthDataProps = {}) => {
  const { isLoggedIn, accessToken, inviteToken } = useAuthStore();

  const {
    data: meData,
    isLoading: isMeLoading,
    isSuccess: isMeSuccess,
    isError: isMeError,
  } = useMeQuery({ enabled: isMeQueryEnabled && isLoggedIn });

  const isAuthError = isMeError || !accessToken;

  const { data, isLoading: isFirstUserLoading } = useQuery({
    queryKey: ['is-first-user'],
    queryFn: api.isFirstUser,
    enabled: isFirstUserQueryEnabled && isAuthError,
    refetchOnMount: false,
  });

  const { data: ssoData, isLoading: isSsoLoading } = useSsoStatusQuery({
    enabled: isAuthError,
  });

  const me = meData?.user;
  const isAnon = !!me && me.anonymous === true;
  const isRegistered = !!me && me.anonymous === false;
  const isFirstUser = !!data?.isFirstUser;
  const isInvited = !!inviteToken;
  const isSsoEnabled = !!ssoData?.enabled;

  const signUpPath =
    isFirstUser || !inviteToken
      ? NavigationPaths.SignUp
      : `${NavigationPaths.SignUp}/${inviteToken}`;

  const getShowSignUp = () => {
    if (isAnon) {
      return true;
    }
    if (isLoggedIn) {
      return false;
    }
    return isFirstUser || isInvited || isSsoEnabled;
  };

  return {
    isAnon,
    isRegistered,
    isInvited: !!inviteToken,
    isFirstUser: data?.isFirstUser,
    isFirstUserLoading,
    isSsoEnabled,
    isSsoLoading,
    showSignUp: getShowSignUp(),
    inviteToken,
    signUpPath,
    isMeLoading,
    isMeSuccess,
    isMeError,
    isAuthError,
    isLoggedIn,
    me,
  };
};
