import { api } from '@/client/api-client';
import { LocalStorageKeys } from '@/constants/shared.constants';
import { handleError } from '@/lib/error.utils';
import { getPushSubscriptionState } from '@/lib/pwa.utils';
import { useAuthStore } from '@/store/auth.store';
import { installFakePush } from '@/test/lib/fake-push';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { LoginForm } from '../login-form';

vi.mock('@/lib/error.utils', () => ({ handleError: vi.fn() }));
vi.mock('virtual:pwa-register', () => ({ registerSW: vi.fn() }));
vi.mock('@/client/api-client', () => ({
  api: {
    login: vi.fn().mockResolvedValue({ access_token: 'next' }),
    getPushSubscriptionStatus: vi.fn().mockResolvedValue({ subscribed: false }),
    deletePushSubscription: vi.fn().mockRejectedValue(new Error('offline')),
    createPushSubscription: vi.fn(),
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const login = () => {
  vi.mocked(localStorage.getItem).mockReturnValue('previous');
  useAuthStore.setState({ accessToken: 'previous' });
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <LoginForm />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.change(container.querySelector('input[type=email]')!, {
    target: { value: 'next@example.com' },
  });
  fireEvent.change(container.querySelector('input[type=password]')!, {
    target: { value: 'correct horse battery staple' },
  });
  fireEvent.submit(container.querySelector('form')!);
};

it('retires the previous device before replacing credentials even when DELETE fails', async () => {
  const { subscription, notification } = installFakePush();
  login();
  await waitFor(() =>
    expect(localStorage.setItem).toHaveBeenCalledWith(
      LocalStorageKeys.AccessToken,
      'next',
    ),
  );
  expect(subscription.unsubscribe).toHaveBeenCalledBefore(
    vi.mocked(localStorage.setItem),
  );
  expect(notification.close).toHaveBeenCalledBefore(
    vi.mocked(localStorage.setItem),
  );
  expect(api.deletePushSubscription).toHaveBeenCalledWith(
    subscription.endpoint,
  );
  expect(api.createPushSubscription).not.toHaveBeenCalled();
});

it('does not report another account’s browser subscription as enabled', async () => {
  installFakePush();
  expect(await getPushSubscriptionState('AQID')).toBe('off');
});

it('preserves an existing subscription only when the incoming account owns it', async () => {
  const { subscription } = installFakePush();
  vi.mocked(api.getPushSubscriptionStatus).mockResolvedValueOnce({
    subscribed: true,
  });
  login();
  await waitFor(() =>
    expect(localStorage.setItem).toHaveBeenCalledWith(
      LocalStorageKeys.AccessToken,
      'next',
    ),
  );
  expect(api.getPushSubscriptionStatus).toHaveBeenCalledWith(
    subscription.toJSON(),
    'next',
  );
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
  expect(api.deletePushSubscription).not.toHaveBeenCalled();
});

it('refuses to switch if local revocation fails', async () => {
  const { subscription, notification } = installFakePush();
  subscription.unsubscribe.mockRejectedValue(new Error('failed'));
  login();
  await waitFor(() => expect(handleError).toHaveBeenCalled());
  expect(notification.close).toHaveBeenCalled();
  expect(localStorage.setItem).not.toHaveBeenCalled();
  expect(useAuthStore.getState().accessToken).toBe('previous');
});

it('retires unverified subscriptions when ownership cannot be checked', async () => {
  const { subscription } = installFakePush();
  vi.mocked(api.getPushSubscriptionStatus).mockRejectedValueOnce(
    new Error('offline'),
  );
  login();
  await waitFor(() => expect(useAuthStore.getState().accessToken).toBe('next'));
  expect(subscription.unsubscribe).toHaveBeenCalled();
  expect(api.createPushSubscription).not.toHaveBeenCalled();
});
