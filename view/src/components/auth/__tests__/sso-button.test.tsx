import { SsoButton } from '@/components/auth/sso-button';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({
  apiMock: { getSsoStatus: vi.fn(), startSso: vi.fn() },
}));

vi.mock('@/client/api-client', () => ({ api: apiMock }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const renderButton = (enabled: boolean) => {
  apiMock.getSsoStatus.mockResolvedValue({ enabled });
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <SsoButton />
    </QueryClientProvider>,
  );
  return queryClient;
};

describe('SsoButton', () => {
  it('should show when SSO is enabled', async () => {
    renderButton(true);

    expect(
      await screen.findByRole('button', {
        name: 'auth.actions.continueWithSso',
      }),
    ).toBeEnabled();
  });

  it('should stay hidden when SSO is off', async () => {
    const queryClient = renderButton(false);

    await waitFor(() =>
      expect(queryClient.getQueryData(['auth', 'sso'])).toEqual({
        enabled: false,
      }),
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
