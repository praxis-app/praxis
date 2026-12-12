import { vi } from 'vitest';

export const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1';

export const installFakePush = () => {
  const subscription = {
    endpoint: ENDPOINT,
    toJSON: () => ({
      endpoint: ENDPOINT,
      keys: { p256dh: 'public', auth: 'auth' },
    }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
  const notification = { close: vi.fn() };
  const registration = {
    pushManager: {
      getSubscription: vi.fn().mockResolvedValue(subscription),
    },
    getNotifications: vi.fn().mockResolvedValue([notification]),
  };

  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: vi.fn().mockResolvedValue(registration) },
  });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { permission: 'granted' });

  return { subscription, notification };
};
