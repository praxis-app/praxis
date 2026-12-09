export const DEFAULT_PUSH_TITLE = 'Praxis';
export const DEFAULT_PUSH_BODY = 'You have a new notification.';
export const PUSH_NOTIFICATION_ICON = '/icons/pwa-192.png';

interface PushPayload {
  title?: unknown;
  body?: unknown;
  path?: unknown;
  tag?: unknown;
}

interface PushNotification {
  title: string;
  options: NotificationOptions;
}

interface NotificationWindow {
  url: string;
  focus: () => Promise<unknown>;
}

interface NotificationClients {
  matchAll: (options: {
    type: 'window';
    includeUncontrolled: boolean;
  }) => Promise<readonly NotificationWindow[]>;
  openWindow: (url: string) => Promise<unknown>;
}

const readPayload = (readJson: () => unknown): PushPayload => {
  try {
    const data = readJson();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
};

export const buildPushNotification = (
  readJson: () => unknown,
): PushNotification => {
  const payload = readPayload(readJson);
  const title =
    typeof payload.title === 'string' ? payload.title : DEFAULT_PUSH_TITLE;
  const body =
    typeof payload.body === 'string' ? payload.body : DEFAULT_PUSH_BODY;

  return {
    title,
    options: {
      body,
      icon: PUSH_NOTIFICATION_ICON,
      badge: PUSH_NOTIFICATION_ICON,
      data: { path: payload.path },
      ...(typeof payload.tag === 'string' ? { tag: payload.tag } : {}),
    },
  };
};

export const toSafeNotificationUrl = (path: unknown, origin: string) => {
  const fallback = new URL('/', origin).href;
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//')
  ) {
    return fallback;
  }
  try {
    const url = new URL(path, origin);
    return url.origin === origin ? url.href : fallback;
  } catch {
    return fallback;
  }
};

interface NotificationTargetResult {
  url: string;
  windowUrls: string[];
  action: 'focused' | 'opened';
  openWindowFailed?: boolean;
}

export const openNotificationTarget = async (
  clients: NotificationClients,
  path: unknown,
  origin: string,
): Promise<NotificationTargetResult> => {
  const url = toSafeNotificationUrl(path, origin);
  const windows = await clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  const windowUrls = windows.map((client) => client.url);

  const existing = windows.find((client) => client.url === url);
  if (existing) {
    await existing.focus();
    return { url, windowUrls, action: 'focused' };
  }

  const opened = await clients.openWindow(url);
  return { url, windowUrls, action: 'opened', openWindowFailed: !opened };
};
