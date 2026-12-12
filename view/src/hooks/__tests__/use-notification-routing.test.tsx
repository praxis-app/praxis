import { useNotificationRouting } from '@/hooks/use-notification-routing';
import { NOTIFICATION_ROUTE_MESSAGE } from '@/lib/push-notification.utils';
import { blockInterruptions } from '@/lib/interruption-guard.utils';
import { act, renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const serviceWorker = new EventTarget();

const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={['/explore']}>{children}</MemoryRouter>
);

const renderRouting = () =>
  renderHook(
    () => {
      useNotificationRouting();
      const location = useLocation();
      return `${location.pathname}${location.search}`;
    },
    { wrapper },
  );

const sendRouteMessage = (data: unknown) => {
  const port = { postMessage: vi.fn() };
  act(() => {
    serviceWorker.dispatchEvent(
      Object.assign(new Event('message'), { data, ports: [port] }),
    );
  });
  return port;
};

describe('useNotificationRouting', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: serviceWorker,
    });
  });

  it('routes to the notification target and accepts', () => {
    const { result } = renderRouting();

    const port = sendRouteMessage({
      type: NOTIFICATION_ROUTE_MESSAGE,
      path: '/s/demo/c/123?thread=10',
    });

    expect(result.current).toBe('/s/demo/c/123?thread=10');
    expect(port.postMessage).toHaveBeenCalledWith({ accepted: true });
  });

  it('declines while routing is blocked by an active call', () => {
    const { result } = renderRouting();
    const release = blockInterruptions();

    const port = sendRouteMessage({
      type: NOTIFICATION_ROUTE_MESSAGE,
      path: '/s/demo/c/123',
    });
    release();

    expect(result.current).toBe('/explore');
    expect(port.postMessage).toHaveBeenCalledWith({ accepted: false });
  });

  it('declines paths outside the app', () => {
    const { result } = renderRouting();

    const port = sendRouteMessage({
      type: NOTIFICATION_ROUTE_MESSAGE,
      path: '//evil.example.com/phish',
    });

    expect(result.current).toBe('/explore');
    expect(port.postMessage).toHaveBeenCalledWith({ accepted: false });
  });
});
