import {
  applyAppUpdate,
  getIsUpdateWaiting,
  subscribeToAppUpdate,
} from '@/lib/pwa.utils';
import { useSyncExternalStore } from 'react';

export const useAppUpdate = () => {
  const isUpdateWaiting = useSyncExternalStore(
    subscribeToAppUpdate,
    getIsUpdateWaiting,
  );
  return { isUpdateWaiting, applyAppUpdate };
};
