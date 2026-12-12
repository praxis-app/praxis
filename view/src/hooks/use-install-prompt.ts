import {
  getCanPromptInstall,
  promptInstall,
  subscribeToInstallPrompt,
} from '@/lib/pwa.utils';
import { useSyncExternalStore } from 'react';

export const useInstallPrompt = () => {
  const canPromptInstall = useSyncExternalStore(
    subscribeToInstallPrompt,
    getCanPromptInstall,
  );
  return { canPromptInstall, promptInstall };
};
