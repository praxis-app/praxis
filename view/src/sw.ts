/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

interface PushPayload {
  title?: unknown;
  body?: unknown;
  path?: unknown;
  tag?: unknown;
}

const DEFAULT_TITLE = 'Praxis';
const DEFAULT_BODY = 'You have a new notification.';

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api(\/|\?|$)/],
  }),
);

const toSafeUrl = (path: unknown) => {
  const fallback = new URL('/', self.location.origin).href;
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//')
  ) {
    return fallback;
  }
  try {
    const url = new URL(path, self.location.origin);
    return url.origin === self.location.origin ? url.href : fallback;
  } catch {
    return fallback;
  }
};

const parsePayload = (event: PushEvent): PushPayload => {
  try {
    const data = event.data?.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
};

self.addEventListener('push', (event) => {
  const payload = parsePayload(event);
  const title =
    typeof payload.title === 'string' ? payload.title : DEFAULT_TITLE;
  const body = typeof payload.body === 'string' ? payload.body : DEFAULT_BODY;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/pwa-192.png',
      badge: '/icons/pwa-192.png',
      data: { path: payload.path },
      ...(typeof payload.tag === 'string' ? { tag: payload.tag } : {}),
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = toSafeUrl(event.notification.data?.path);

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const existing = windows.find((client) => client.url === url);
      if (existing) {
        await existing.focus();
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
