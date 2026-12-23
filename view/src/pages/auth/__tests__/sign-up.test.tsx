import { SignUp } from '@/pages/auth/sign-up';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    getSsoStatus: vi.fn(),
    isFirstUser: vi.fn(),
    isValidInvite: vi.fn(),
  },
}));

vi.mock('@/client/api-client', () => ({ api: apiMock }));
vi.mock('@/components/nav/top-nav', () => ({ TopNav: () => null }));
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

it('should keep the password form when the SSO check fails', async () => {
  apiMock.getSsoStatus.mockRejectedValue(new Error('Not found'));
  apiMock.isFirstUser.mockResolvedValue({ isFirstUser: false });
  apiMock.isValidInvite.mockResolvedValue({ isValidInvite: true });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/auth/signup/token']}>
        <Routes>
          <Route path="/auth/signup/:token" element={<SignUp />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByLabelText('auth.labels.email');

  // The form checks SSO as well, which must not start over once it shows
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(screen.getByLabelText('auth.labels.email')).toBeInTheDocument();
  expect(apiMock.getSsoStatus).toHaveBeenCalledTimes(1);
});
