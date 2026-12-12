import { api } from '@/client/api-client';
import { registerSW } from 'virtual:pwa-register';
import { whenInterruptible } from './interruption-guard.utils';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

let installPromptEvent: BeforeInstallPromptEvent | null = null;
const installPromptListeners = new Set<() => void>();

let isUpdateWaiting = false;
let updateServiceWorker: (() => Promise<void>) | undefined;
const updateListeners = new Set<() => void>();

const notifyInstallPromptListeners = () => {
  installPromptListeners.forEach((listener) => listener());
};

const watchForUpdates = (registration: ServiceWorkerRegistration) => {
  let lastCheckedAt = Date.now();

  const checkForUpdate = () => {
    const isDue = Date.now() - lastCheckedAt >= UPDATE_CHECK_INTERVAL_MS;
    if (!isDue || document.visibilityState !== 'visible' || !navigator.onLine) {
      return;
    }
    lastCheckedAt = Date.now();
    registration.update().catch(() => undefined);
  };

  document.addEventListener('visibilitychange', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
  setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
};

export const initPwa = () => {
  updateServiceWorker = registerSW({
    immediate: true,
    onNeedRefresh() {
      isUpdateWaiting = true;
      updateListeners.forEach((listener) => listener());
    },
    onNeedReload() {
      whenInterruptible(() => window.location.reload());
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        watchForUpdates(registration);
      }
    },
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPromptEvent = event as BeforeInstallPromptEvent;
    notifyInstallPromptListeners();
  });
  window.addEventListener('appinstalled', () => {
    installPromptEvent = null;
    notifyInstallPromptListeners();
  });
};

export const subscribeToInstallPrompt = (listener: () => void) => {
  installPromptListeners.add(listener);
  return () => {
    installPromptListeners.delete(listener);
  };
};

export const getCanPromptInstall = () => !!installPromptEvent;

export const subscribeToAppUpdate = (listener: () => void) => {
  updateListeners.add(listener);
  return () => {
    updateListeners.delete(listener);
  };
};

export const getIsUpdateWaiting = () => isUpdateWaiting;

export const applyAppUpdate = async () => {
  await updateServiceWorker?.();
};

export const promptInstall = async () => {
  if (!installPromptEvent) {
    return;
  }
  const event = installPromptEvent;
  installPromptEvent = null;
  notifyInstallPromptListeners();
  await event.prompt();
};

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  ('standalone' in navigator && navigator.standalone === true);

export const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isPushSupported = () =>
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

const decodeBase64Url = (value: string) => {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

const getPushRegistration = async () => {
  if (!isPushSupported()) {
    return null;
  }
  return (await navigator.serviceWorker.getRegistration()) ?? null;
};

const getPushSubscription = async () => {
  const registration = await getPushRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
};

export const hasPushSubscription = async () =>
  Notification.permission === 'granted' && !!(await getPushSubscription());

export const enablePush = async (publicKey: string) => {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return false;
  }

  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeBase64Url(publicKey),
    }));

  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) {
    await subscription.unsubscribe();
    return false;
  }

  await api.createPushSubscription({
    endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  });
  return true;
};

export const disablePush = async () => {
  const subscription = await getPushSubscription();
  if (!subscription) {
    return;
  }
  try {
    await api.deletePushSubscription(subscription.endpoint);
  } finally {
    await revokeLocalPush();
  }
};

export const revokeLocalPush = async () => {
  const registration = await getPushRegistration();
  if (!registration) {
    return;
  }
  const subscription = await registration.pushManager.getSubscription();
  await subscription?.unsubscribe();
  const notifications = await registration.getNotifications();
  notifications.forEach((notification) => notification.close());
};
