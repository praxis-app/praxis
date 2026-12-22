import { api } from '@/client/api-client';
import { LocalStorageKeys } from '@/constants/shared.constants';
import { useAuthStore } from '@/store/auth.store';
import { toast } from 'sonner';
import { registerSW } from 'virtual:pwa-register';
import { whenInterruptible } from './interruption-guard.utils';
import { queryClient } from './query-client';
import { t } from './shared.utils';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const PUSH_READY_TIMEOUT_MS = 5_000;
const LOGOUT_PUSH_TIMEOUT_MS = 5_000;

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

  const syncWaitingUpdate = () => {
    const waiting =
      !!registration.active && registration.waiting?.state === 'installed';
    if (waiting === isUpdateWaiting) return;
    isUpdateWaiting = waiting;
    updateListeners.forEach((listener) => listener());
  };

  const observeWorkers = () => {
    registration.installing?.addEventListener('statechange', observeWorkers);
    registration.waiting?.addEventListener('statechange', observeWorkers);
    syncWaitingUpdate();
  };

  registration.addEventListener('updatefound', observeWorkers);
  observeWorkers();

  const checkForUpdate = () => {
    observeWorkers();
    const isDue = Date.now() - lastCheckedAt >= UPDATE_CHECK_INTERVAL_MS;
    if (!isDue || document.visibilityState !== 'visible' || !navigator.onLine) {
      return;
    }
    lastCheckedAt = Date.now();
    registration.update().catch(() => undefined);
  };

  document.addEventListener('visibilitychange', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
  window.addEventListener('pageshow', checkForUpdate);
  setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
};

export const initPwa = () => {
  let reloadRequested = false;
  const reloadAfterUpdate = () => {
    if (reloadRequested) return;
    reloadRequested = true;
    whenInterruptible(() => window.location.reload());
  };

  if (navigator.serviceWorker?.controller) {
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      reloadAfterUpdate,
    );
  }

  updateServiceWorker = registerSW({
    immediate: true,
    onNeedReload: reloadAfterUpdate,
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

const subscriptionData = (subscription: PushSubscription) => {
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) {
    return null;
  }
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
};

const ownsSubscription = async (
  subscription: PushSubscription,
  token?: string,
) => {
  const data = subscriptionData(subscription);
  return (
    !!data && (await api.getPushSubscriptionStatus(data, token)).subscribed
  );
};

const matchesPushKey = (subscription: PushSubscription, key: Uint8Array) => {
  const current = subscription.options.applicationServerKey;
  if (!current || current.byteLength !== key.length) return false;
  const bytes = new Uint8Array(current);
  return key.every((byte, i) => byte === bytes[i]);
};

export const getPushSubscriptionState = async (publicKey: string) => {
  if (Notification.permission !== 'granted') return 'off';
  const registration = await getPushRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription || !(await ownsSubscription(subscription))) return 'off';
  return matchesPushKey(subscription, decodeBase64Url(publicKey))
    ? 'enabled'
    : 'keyChanged';
};

const withPushLock = <T>(operation: () => Promise<T>, signal?: AbortSignal) =>
  navigator.locks
    ? navigator.locks.request('praxis-push', { signal }, operation)
    : operation();

const waitForPushRegistration = async () => {
  let timer: number | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = window.setTimeout(() => resolve(null), PUSH_READY_TIMEOUT_MS);
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
};

export const enablePush = async () => {
  const token = useAuthStore.getState().accessToken;
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return false;
  }

  const registration = await waitForPushRegistration();
  if (!registration) {
    toast(t('settings.errors.pushUnavailable'));
    return false;
  }
  return withPushLock(async () => {
    if (
      !token ||
      token !== localStorage.getItem(LocalStorageKeys.AccessToken)
    ) {
      return false;
    }
    const { publicKey } = await api.getPushPublicKey();
    if (!publicKey) return false;
    const applicationServerKey = decodeBase64Url(publicKey);
    const manager = registration.pushManager;
    let subscription = await manager.getSubscription();
    if (subscription && !matchesPushKey(subscription, applicationServerKey)) {
      if (token !== localStorage.getItem(LocalStorageKeys.AccessToken)) {
        return false;
      }
      await api.deletePushSubscription(subscription.endpoint);
      if (
        !(await subscription.unsubscribe()) &&
        (await manager.getSubscription())
      ) {
        throw new Error(t('auth.errors.pushCleanup'));
      }
      subscription = null;
    }
    subscription ??= await manager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });

    const data = subscriptionData(subscription);
    if (!data) {
      await subscription.unsubscribe();
      return false;
    }

    if (token !== localStorage.getItem(LocalStorageKeys.AccessToken)) {
      return false;
    }
    await api.createPushSubscription(data);
    return true;
  });
};

const closeNotifications = async (registration: ServiceWorkerRegistration) => {
  if (Notification.permission !== 'granted' || !registration.getNotifications)
    return;
  const notifications = await registration.getNotifications();
  notifications.forEach((notification) => notification.close());
};

const retirePush = async ({
  nextToken,
  localOnly = false,
  signal,
}: { nextToken?: string; localOnly?: boolean; signal?: AbortSignal } = {}) => {
  const registration = await getPushRegistration();
  if (!registration || signal?.aborted) return;
  const subscription = await registration.pushManager.getSubscription();
  if (signal?.aborted) return;
  if (
    subscription &&
    nextToken &&
    (await ownsSubscription(subscription, nextToken).catch(() => false))
  ) {
    return;
  }

  const deleteFromServer = async () => {
    if (!subscription || localOnly) return;
    if (nextToken && !localStorage.getItem(LocalStorageKeys.AccessToken))
      return;
    await api.deletePushSubscription(subscription.endpoint);
  };

  const [removed, closed, deleted] = await Promise.allSettled([
    subscription?.unsubscribe(),
    closeNotifications(registration),
    deleteFromServer(),
  ]);
  if (removed.status === 'rejected') throw removed.reason;
  if (closed.status === 'rejected') throw closed.reason;
  if (!nextToken && deleted.status === 'rejected') throw deleted.reason;
  if (
    removed.value === false &&
    (await registration.pushManager.getSubscription())
  ) {
    throw new Error(t('auth.errors.pushCleanup'));
  }
};

export const disablePush = () => withPushLock(() => retirePush());

export const cleanUpPushOnLogout = async () => {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: number | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = window.setTimeout(() => {
      controller.abort();
      resolve();
    }, LOGOUT_PUSH_TIMEOUT_MS);
  });
  try {
    await withPushLock(
      () => Promise.race([retirePush({ signal }), timeout]),
      signal,
    );
  } finally {
    window.clearTimeout(timer);
  }
};

export const revokeLocalPush = () =>
  withPushLock(() => retirePush({ localOnly: true }));

export const storeSessionToken = (token: string) =>
  withPushLock(async () => {
    try {
      await retirePush({ nextToken: token });
    } catch {
      throw new Error(t('auth.errors.pushCleanup'));
    }
    const previous = localStorage.getItem(LocalStorageKeys.AccessToken);
    localStorage.setItem(LocalStorageKeys.AccessToken, token);
    if (previous && previous !== token) queryClient.clear();
  });

export const setAppBadge = (count: number) => {
  if (!('setAppBadge' in navigator)) {
    return;
  }
  const update =
    count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge();
  void update.catch(() => undefined);
};

export const resetApp = async () => {
  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.map((name) => caches.delete(name)));
  const registration = await navigator.serviceWorker?.getRegistration();
  await registration?.update().catch(() => undefined);
  whenInterruptible(() => window.location.reload());
};
