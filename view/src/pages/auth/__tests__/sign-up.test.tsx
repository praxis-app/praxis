import { SignUp } from '@/pages/auth/sign-up';
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    getSsoStatus: vi.fn(),
    isFirstUser: vi.fn(),
    isValidInvite: vi.fn(),
  },
}));

vi.mock('@/client/api-client', () => ({ api: apiMock }));
vi.mock('@/components/nav/top-nav', async () => {
  const { useAuthData } = await import('@/hooks/use-auth-data');
  return {
    TopNav: () => {
      useAuthData();
      return null;
    },
  };
});
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const renderSignUp = (path: string) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/auth/signup/:token?" element={<SignUp />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
};

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.getSsoStatus.mockRejectedValue(new Error('Not found'));
  apiMock.isFirstUser.mockResolvedValue({ isFirstUser: false });
  apiMock.isValidInvite.mockResolvedValue({ isValidInvite: true });
});

afterEach(() => {
  focusManager.setFocused(undefined);
});

it('should keep what was typed when a failed SSO check runs again', async () => {
  const queryClient = renderSignUp('/auth/signup/token');
  const email = await screen.findByLabelText('auth.labels.email');
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  fireEvent.change(email, { target: { value: 'ada@example.com' } });

  // Coming back to the tab repeats a check that failed
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await waitFor(() => expect(apiMock.getSsoStatus).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));

  expect(screen.getByLabelText('auth.labels.email')).toHaveValue(
    'ada@example.com',
  );
});

it('should ask for an invite once when the SSO check fails', async () => {
  const queryClient = renderSignUp('/auth/signup');

  await screen.findByText('invites.prompts.inviteRequired');
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));

  expect(apiMock.getSsoStatus).toHaveBeenCalledTimes(1);
});
