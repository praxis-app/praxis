import { ConnectionLostScreen } from '@/components/app/connection-lost-screen';
import { ChannelSkeleton } from '@/components/channels/channel-skeleton';
import { NavigationPaths } from '@/constants/shared.constants';
import { useAuthData } from '@/hooks/use-auth-data';
import { useMeQuery } from '@/hooks/use-me-query';
import { ServerHomePage } from '@/pages/servers/server-home-page';
import { useAppStore } from '@/store/app.store';
import { useAuthStore } from '@/store/auth.store';
import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';

export const RootPage = () => {
  const { accessToken } = useAuthStore();
  const { isLoggedIn, isMeLoading, isRegistered } = useAuthData();
  const { isAppLoading } = useAppStore();
  const {
    data: meData,
    isError: isMeError,
    isFetching: isMeFetching,
    fetchStatus: meFetchStatus,
    refetch: refetchMe,
  } = useMeQuery();

  const isSessionPending = !!accessToken && !meData;
  const isSessionUnresolved =
    isSessionPending && (isMeError || meFetchStatus === 'paused');

  useEffect(() => {
    if (!isSessionUnresolved) {
      return;
    }
    const handleOnline = () => void refetchMe();
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [isSessionUnresolved, refetchMe]);

  if (isSessionUnresolved) {
    return (
      <ConnectionLostScreen
        isRetrying={isMeFetching && meFetchStatus !== 'paused'}
        onRetry={() => void refetchMe()}
      />
    );
  }

  if (isSessionPending || isAppLoading || (isLoggedIn && isMeLoading)) {
    return <ChannelSkeleton />;
  }

  if (isRegistered) {
    return <ServerHomePage />;
  }

  return <Navigate to={NavigationPaths.About} replace />;
};
