/// <reference lib="webworker" />
import { cacheNames } from 'workbox-core';
import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import {
  buildPushNotification,
  openNotificationTarget,
} from './lib/push-notification.utils';

declare const __PWA_RECOVERY__: boolean;

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

if (__PWA_RECOVERY__) {
  self.addEventListener('install', (event) => {
    event.waitUntil(self.skipWaiting());
  });
  self.addEventListener('activate', (event) => {
    event.waitUntil(self.caches.delete(cacheNames.precache));
  });
} else {
  precacheAndRoute(self.__WB_MANIFEST);
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('/index.html'), {
      denylist: [/^\/api(\/|\?|$)/],
    }),
  );
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

self.addEventListener('push', (event) => {
  const { title, options } = buildPushNotification(() => event.data?.json());
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    openNotificationTarget(
      self.clients,
      event.notification.data?.path,
      self.location.origin,
    ).then(
      (result) => console.debug('[push] notificationclick', result),
      (error) => console.error('[push] notificationclick failed', error),
    ),
  );
});
