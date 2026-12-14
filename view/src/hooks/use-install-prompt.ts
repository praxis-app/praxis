import {
  getCanPromptInstall,
  isIos,
  isStandalone,
  promptInstall,
  subscribeToInstallPrompt,
} from '@/lib/pwa.utils';
import { useSyncExternalStore } from 'react';

export const useInstallPrompt = () => {
  const canPromptInstall = useSyncExternalStore(
    subscribeToInstallPrompt,
    getCanPromptInstall,
  );
  const isInstalled = isStandalone();
  const showIosHint = !isInstalled && !canPromptInstall && isIos();
  const canInstall = !isInstalled && (canPromptInstall || showIosHint);

  return { canInstall, canPromptInstall, showIosHint, promptInstall };
};
