import {
  buildPushNotification,
  DEFAULT_PUSH_BODY,
  DEFAULT_PUSH_TITLE,
  openNotificationTarget,
  PUSH_NOTIFICATION_ICON,
  toSafeNotificationUrl,
} from '@/lib/push-notification.utils';
import { describe, expect, it, vi } from 'vitest';

const ORIGIN = 'https://praxis.example.org';

const createClients = (urls: string[] = []) => {
  const windows = urls.map((url) => ({
    url,
    focus: vi.fn().mockResolvedValue(undefined),
  }));
  return {
    windows,
    matchAll: vi.fn().mockResolvedValue(windows),
    openWindow: vi.fn().mockResolvedValue(null),
  };
};

describe('buildPushNotification', () => {
  it('should use the payload title, body, path, and tag', () => {
    const notification = buildPushNotification(() => ({
      title: 'Praxis',
      body: 'Someone replied to you',
      path: '/s/demo/c/123',
      tag: 'notification-1',
    }));

    expect(notification).toEqual({
      title: 'Praxis',
      options: {
        body: 'Someone replied to you',
        icon: PUSH_NOTIFICATION_ICON,
        badge: PUSH_NOTIFICATION_ICON,
        data: { path: '/s/demo/c/123' },
        tag: 'notification-1',
      },
    });
  });

  it('should fall back to generic text when the payload is empty', () => {
    const notification = buildPushNotification(() => undefined);

    expect(notification.title).toBe(DEFAULT_PUSH_TITLE);
    expect(notification.options.body).toBe(DEFAULT_PUSH_BODY);
    expect(notification.options).not.toHaveProperty('tag');
  });

  it('should fall back to generic text when the payload is not JSON', () => {
    const notification = buildPushNotification(() => {
      throw new SyntaxError('Unexpected token');
    });

    expect(notification.title).toBe(DEFAULT_PUSH_TITLE);
    expect(notification.options.body).toBe(DEFAULT_PUSH_BODY);
  });

  it('should ignore fields with the wrong type', () => {
    const notification = buildPushNotification(() => ({
      title: 42,
      body: { text: 'nested' },
      tag: ['notification-1'],
    }));

    expect(notification.title).toBe(DEFAULT_PUSH_TITLE);
    expect(notification.options.body).toBe(DEFAULT_PUSH_BODY);
    expect(notification.options).not.toHaveProperty('tag');
  });
});

describe('toSafeNotificationUrl', () => {
  it('should keep same-origin paths with their query and hash', () => {
    expect(toSafeNotificationUrl('/s/demo/c/123?message=1#top', ORIGIN)).toBe(
      `${ORIGIN}/s/demo/c/123?message=1#top`,
    );
  });

  it.each([
    ['an absolute external URL', 'https://evil.example.com/phish'],
    ['a protocol-relative URL', '//evil.example.com/phish'],
    ['a backslash-prefixed URL', '/\\evil.example.com/phish'],
    ['a javascript URL', 'javascript:alert(1)'],
    ['a relative path', 's/demo/c/123'],
    ['a missing path', undefined],
    ['a non-string path', 123],
  ])('should fall back to the root for %s', (_label, path) => {
    expect(toSafeNotificationUrl(path, ORIGIN)).toBe(`${ORIGIN}/`);
  });
});

describe('openNotificationTarget', () => {
  it('should focus an open window already showing the target', async () => {
    const clients = createClients([
      `${ORIGIN}/explore`,
      `${ORIGIN}/s/demo/c/123`,
    ]);

    await openNotificationTarget(clients, '/s/demo/c/123', ORIGIN);

    expect(clients.windows[1].focus).toHaveBeenCalledOnce();
    expect(clients.windows[0].focus).not.toHaveBeenCalled();
    expect(clients.openWindow).not.toHaveBeenCalled();
  });

  it('should open a new window when no window shows the target', async () => {
    const clients = createClients([`${ORIGIN}/explore`]);

    const result = await openNotificationTarget(
      clients,
      '/s/demo/c/123',
      ORIGIN,
    );

    expect(clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/s/demo/c/123`);
    expect(clients.windows[0].focus).not.toHaveBeenCalled();
    expect(result).toEqual({
      url: `${ORIGIN}/s/demo/c/123`,
      windowUrls: [`${ORIGIN}/explore`],
      action: 'opened',
      openWindowFailed: true,
    });
  });

  it('should include uncontrolled windows when looking for the target', async () => {
    const clients = createClients();

    await openNotificationTarget(clients, '/s/demo/c/123', ORIGIN);

    expect(clients.matchAll).toHaveBeenCalledWith({
      type: 'window',
      includeUncontrolled: true,
    });
  });

  it('should open the root instead of an external URL', async () => {
    const clients = createClients();

    await openNotificationTarget(clients, 'https://evil.example.com', ORIGIN);

    expect(clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`);
  });
});
