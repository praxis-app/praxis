import { PRAXIS_NAME } from '../constants/app.constants';

export const DEFAULT_PUSH_TITLE = PRAXIS_NAME;
export const DEFAULT_PUSH_BODY = 'You have a new notification.';
export const PUSH_NOTIFICATION_ICON = '/icons/pwa-192.png';
export const NOTIFICATION_ROUTE_MESSAGE = 'praxis:route-notification';
export const PUSH_RECEIVED_MESSAGE = 'praxis:push-received';

const ROUTE_REPLY_TIMEOUT_MS = 1000;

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
  focused: boolean;
  focus: () => Promise<unknown>;
  postMessage: (message: unknown, transfer: Transferable[]) => void;
}

interface NotificationClients {
  matchAll: (options: {
    type: 'window';
    includeUncontrolled: boolean;
  }) => Promise<readonly NotificationWindow[]>;
  openWindow: (url: string) => Promise<NotificationWindow | null>;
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
    typeof payload.title === 'string' &&
    payload.title.toLowerCase() !== PRAXIS_NAME
      ? payload.title
      : DEFAULT_PUSH_TITLE;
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

export const isAppPath = (path: unknown): path is string =>
  typeof path === 'string' &&
  path.startsWith('/') &&
  !path.startsWith('//') &&
  !path.startsWith('/\\');

export const toSafeNotificationUrl = (path: unknown, origin: string) => {
  const fallback = new URL('/', origin).href;
  if (!isAppPath(path)) {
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
  windowCount: number;
  action: 'focused' | 'routed' | 'opened';
  openWindowFailed?: boolean;
}

const requestRoute = (
  target: NotificationWindow,
  path: string,
  timeoutMs: number,
) =>
  new Promise<boolean | undefined>((resolve) => {
    const channel = new MessageChannel();
    let timer: ReturnType<typeof setTimeout> | undefined = undefined;
    const finish = (accepted?: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(accepted);
    };
    timer = setTimeout(() => finish(), timeoutMs);
    channel.port1.onmessage = (event) => finish(event.data?.accepted === true);
    target.postMessage({ type: NOTIFICATION_ROUTE_MESSAGE, path }, [
      channel.port2,
    ]);
  });

export const openNotificationTarget = async (
  clients: NotificationClients,
  path: unknown,
  origin: string,
  replyTimeoutMs = ROUTE_REPLY_TIMEOUT_MS,
): Promise<NotificationTargetResult> => {
  const url = toSafeNotificationUrl(path, origin);
  const windows = await clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  });
  const windowCount = windows.length;

  const candidate =
    windows.find((client) => client.url === url) ??
    windows.find((client) => client.focused) ??
    windows[0];
  const { pathname, search, hash } = new URL(url);
  const route = async (client: NotificationWindow) => {
    const send = () =>
      requestRoute(client, pathname + search + hash, replyTimeoutMs);
    return (await send()) ?? (await send());
  };

  if (candidate) {
    const focused = await candidate.focus().then(
      () => true,
      () => false,
    );
    if (focused && candidate.url === url) {
      return { windowCount, action: 'focused' };
    }
    if (focused && (await route(candidate))) {
      return { windowCount, action: 'routed' };
    }
  }

  const opened = await clients.openWindow(url);
  if (opened && opened.url !== url && (await route(opened))) {
    return { windowCount, action: 'routed' };
  }
  return { windowCount, action: 'opened', openWindowFailed: !opened };
};
