import { areInterruptionsBlocked } from '@/lib/interruption-guard.utils';
import {
  isAppPath,
  NOTIFICATION_ROUTE_MESSAGE,
} from '@/lib/push-notification.utils';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

export const useNotificationRouting = () => {
  const navigate = useNavigate();

  useEffect(() => {
    const serviceWorker = navigator.serviceWorker;
    if (!serviceWorker) {
      return;
    }

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type !== NOTIFICATION_ROUTE_MESSAGE) {
        return;
      }
      const path: unknown = event.data.path;
      const canRoute = isAppPath(path) && !areInterruptionsBlocked();
      event.ports[0]?.postMessage({ accepted: canRoute });
      if (canRoute) {
        void navigate(path);
      }
    };

    serviceWorker.addEventListener('message', handleMessage);
    return () => serviceWorker.removeEventListener('message', handleMessage);
  }, [navigate]);
};
