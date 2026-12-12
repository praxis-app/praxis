import { api } from '@/client/api-client';
import { useMeQuery } from '@/hooks/use-me-query';
import { useAuthStore } from '@/store/auth.store';
import { installFakePush } from '@/test/lib/fake-push';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('virtual:pwa-register', () => ({ registerSW: vi.fn() }));
vi.mock('@/client/api-client', () => ({
  api: { deletePushSubscription: vi.fn(), getCurrentUser: vi.fn() },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {children}
  </QueryClientProvider>
);

const unauthorizedError = () =>
  new AxiosError('Unauthorized', '401', undefined, undefined, {
    status: 401,
    statusText: 'Unauthorized',
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe('useMeQuery expired session', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('revokes browser push when the session is rejected', async () => {
    const { subscription, notification } = installFakePush();
    vi.mocked(api.getCurrentUser).mockRejectedValue(unauthorizedError());
    useAuthStore.setState({ accessToken: 'expired-token', isLoggedIn: true });

    const { result } = renderHook(() => useMeQuery(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    await waitFor(() => expect(subscription.unsubscribe).toHaveBeenCalled());
    expect(notification.close).toHaveBeenCalled();
    expect(api.deletePushSubscription).not.toHaveBeenCalled();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });
});
