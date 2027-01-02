import { SessionStorageKeys } from '@/constants/shared.constants';
import { SsoCallbackPage } from '@/pages/auth/sso-callback-page';
import { useNoticesStore } from '@/store/notices.store';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { AxiosError, type AxiosResponse } from 'axios';
import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({
  apiMock: { completeSso: vi.fn() },
}));

vi.mock('@/client/api-client', () => ({ api: apiMock }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const UsernamePage = () => (
  <p>Username for {useLocation().state.suggestedName}</p>
);

const renderPage = () =>
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/auth/sso/callback?code=c&state=s']}>
          <Routes>
            <Route path="/auth/sso/callback" element={<SsoCallbackPage />} />
            <Route path="/auth/login" element={<p>Login page</p>} />
            <Route path="/auth/username" element={<UsernamePage />} />
            <Route path="/" element={<p>Home page</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );

describe('SsoCallbackPage', () => {
  beforeEach(() => {
    apiMock.completeSso.mockReset();
    sessionStorage.setItem(SessionStorageKeys.SsoFlowToken, 'flow-token');
  });

  it('should complete the login only once', async () => {
    apiMock.completeSso.mockResolvedValue({ access_token: 'token' });
    renderPage();

    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(apiMock.completeSso).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(SessionStorageKeys.SsoFlowToken)).toBeNull();
  });

  it('should ask new users for a username', async () => {
    apiMock.completeSso.mockResolvedValue({
      access_token: 'token',
      isNewUser: true,
      suggestedName: 'maria',
    });
    renderPage();

    expect(await screen.findByText('Username for maria')).toBeInTheDocument();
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
