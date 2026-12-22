import { expect, it, vi } from 'vitest';
import {
  buildPushNotification,
  openNotificationTarget,
} from '../push-notification.utils';

const origin = 'https://praxis.test';
const path = '/s/team/c/general?message=42';

it('routes a message tap when the app wakes and its router becomes ready', async () => {
  let awake = false;
  let attempts = 0;
  const client = {
    url: origin + '/',
    focused: false,
    focus: async () => {
      awake = true;
    },
    postMessage: vi.fn((_message: unknown, ports: Transferable[]) => {
      if (!awake || ++attempts === 1) return;
      (ports[0] as MessagePort).postMessage({ accepted: true });
    }),
  };
  const openWindow = vi.fn();
  const result = await openNotificationTarget(
    { matchAll: async () => [client], openWindow },
    path,
    origin,
    50,
  );
  expect(result.action).toBe('routed');
  expect(client.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ path }),
    expect.any(Array),
  );
  expect(openWindow).not.toHaveBeenCalled();
});

it('forwards the deep link when a new window opens at the start URL', async () => {
  const opened = {
    url: origin + '/',
    focused: true,
    focus: vi.fn(),
    postMessage: vi.fn((_message: unknown, ports: Transferable[]) => {
      (ports[0] as MessagePort).postMessage({ accepted: true });
    }),
  };
  const openWindow = vi.fn(async () => opened);
  const result = await openNotificationTarget(
    { matchAll: async () => [], openWindow },
    path,
    origin,
  );
  expect(openWindow).toHaveBeenCalledWith(origin + path);
  expect(result.action).toBe('routed');
  expect(opened.postMessage).toHaveBeenCalledWith(
    expect.objectContaining({ path }),
    expect.any(Array),
  );
});

it.each([undefined, 'Praxis', 'praxis'])(
  'shows lowercase branding for title %s',
  (title) => {
    expect(buildPushNotification(() => ({ title })).title).toBe('praxis');
  },
);
