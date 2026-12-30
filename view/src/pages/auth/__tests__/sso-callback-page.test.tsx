import {
  LocalStorageKeys,
  SessionStorageKeys,
} from '@/constants/shared.constants';
import { SsoCallbackPage } from '@/pages/auth/sso-callback-page';
import { useNoticesStore } from '@/store/notices.store';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    completeSso: vi.fn(),
    deletePushSubscription: vi.fn(),
    getPushSubscriptionStatus: vi.fn(),
  },
}));

vi.mock('@/client/api-client', () => ({ api: apiMock }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const PUSH_ENDPOINT = 'https://fcm.googleapis.com/fcm/send/previous';

const stubPushSubscription = () => {
  const unsubscribe = vi.fn().mockResolvedValue(true);
  const subscription = {
    endpoint: PUSH_ENDPOINT,
    toJSON: () => ({
      endpoint: PUSH_ENDPOINT,
      keys: { p256dh: 'p256dh', auth: 'auth' },
    }),
    unsubscribe,
  };
  const registration = {
    pushManager: { getSubscription: async () => subscription },
  };
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { permission: 'default' });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => registration },
  });
  return unsubscribe;
};

const renderPage = () =>
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/auth/sso/callback?code=c&state=s']}>
          <Routes>
            <Route path="/auth/sso/callback" element={<SsoCallbackPage />} />
            <Route path="/auth/login" element={<p>Login page</p>} />
            <Route path="/" element={<p>Home page</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );

describe('SsoCallbackPage', () => {
  beforeEach(() => {
    Object.values(apiMock).forEach((mock) => mock.mockReset());
    vi.mocked(localStorage.getItem).mockReset();
    sessionStorage.setItem(SessionStorageKeys.SsoFlowToken, 'flow-token');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('should complete the login only once', async () => {
    apiMock.completeSso.mockResolvedValue({ access_token: 'token' });
    renderPage();

    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(apiMock.completeSso).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(SessionStorageKeys.SsoFlowToken)).toBeNull();
  });

  it("should retire the previous account's push before switching", async () => {
    const unsubscribe = stubPushSubscription();
    vi.mocked(localStorage.getItem).mockReturnValue('previous-token');
    apiMock.completeSso.mockResolvedValue({ access_token: 'next-token' });
    apiMock.getPushSubscriptionStatus.mockResolvedValue({ subscribed: false });
    renderPage();

    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(apiMock.deletePushSubscription).toHaveBeenCalledWith(PUSH_ENDPOINT);
    expect(localStorage.setItem).toHaveBeenCalledWith(
      LocalStorageKeys.AccessToken,
      'next-token',
    );
    expect(
      apiMock.deletePushSubscription.mock.invocationCallOrder[0],
    ).toBeLessThan(vi.mocked(localStorage.setItem).mock.invocationCallOrder[0]);
  });

  it('should tell suspended users why they cannot log in', async () => {
    const response = {
      status: 401,
      data: { error: 'This account is suspended.' },
    } as AxiosResponse;
    apiMock.completeSso.mockRejectedValue(
      new AxiosError('', '', undefined, undefined, response),
    );
    renderPage();

    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(useNoticesStore.getState().notices).toEqual([
      expect.objectContaining({ id: 'account' }),
    ]);
  });
});
