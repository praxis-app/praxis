import { api } from '@/client/api-client';
import { LocalStorageKeys } from '@/constants/shared.constants';
import { useLogOut } from '@/hooks/use-log-out';
import { ENDPOINT, installFakePush } from '@/test/lib/fake-push';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('virtual:pwa-register', () => ({ registerSW: vi.fn() }));
vi.mock('@/client/api-client', () => ({
  api: { deletePushSubscription: vi.fn(), logOut: vi.fn() },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

describe('useLogOut push cleanup', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(['unsubscribe', 'delete'])(
    'finishes logout even when push %s never settles',
    async (step) => {
      vi.useFakeTimers();
      const { subscription, notification } = installFakePush();
      const pending = new Promise<never>(() => {});
      if (step === 'unsubscribe')
        subscription.unsubscribe.mockReturnValue(pending);
      vi.mocked(api.deletePushSubscription).mockReturnValue(
        step === 'delete' ? pending : Promise.resolve(),
      );
      vi.mocked(api.logOut).mockResolvedValue(undefined as never);

      const { result } = renderHook(() => useLogOut(), { wrapper });
      await act(async () => {
        result.current.mutate();
        await vi.advanceTimersByTimeAsync(6000);
      });

      expect(subscription.unsubscribe).toHaveBeenCalled();
      expect(notification.close).toHaveBeenCalled();
      expect(api.deletePushSubscription).toHaveBeenCalledWith(ENDPOINT);
      expect(api.logOut).toHaveBeenCalledOnce();
      expect(localStorage.removeItem).toHaveBeenCalledWith(
        LocalStorageKeys.AccessToken,
      );
    },
  );

  it('revokes browser push when server cleanup fails', async () => {
    const { subscription, notification } = installFakePush();
    vi.mocked(api.deletePushSubscription).mockRejectedValue(
      new Error('Network Error'),
    );
    vi.mocked(api.logOut).mockResolvedValue(undefined as never);

    const { result } = renderHook(() => useLogOut(), { wrapper });
    await act(() => result.current.mutateAsync());

    expect(api.deletePushSubscription).toHaveBeenCalledWith(ENDPOINT);
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(notification.close).toHaveBeenCalled();
    expect(localStorage.removeItem).toHaveBeenCalledWith(
      LocalStorageKeys.AccessToken,
    );
  });
});
