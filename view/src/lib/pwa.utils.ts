import { api } from '@/client/api-client';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let installPromptEvent: BeforeInstallPromptEvent | null = null;
const installPromptListeners = new Set<() => void>();

const notifyInstallPromptListeners = () => {
  installPromptListeners.forEach((listener) => listener());
};

export const initPwa = () => {
  registerSW({ immediate: true });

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
