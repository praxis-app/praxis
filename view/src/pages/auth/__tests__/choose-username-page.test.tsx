import { ChooseUsernamePage } from '@/pages/auth/choose-username-page';
import { useAuthStore } from '@/store/auth.store';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiMock } = vi.hoisted(() => ({
  apiMock: { updateUserProfile: vi.fn() },
}));

vi.mock('@/client/api-client', () => ({ api: apiMock }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const renderPage = (state?: { suggestedName: string | null }) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[{ pathname: '/auth/username', state }]}>
        <Routes>
          <Route path="/auth/username" element={<ChooseUsernamePage />} />
          <Route path="/i/:token/join" element={<p>Invite page</p>} />
          <Route path="/" element={<p>Home page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const submit = () =>
  fireEvent.click(
    screen.getByRole('button', { name: 'auth.actions.continue' }),
  );

describe('ChooseUsernamePage', () => {
  beforeEach(() => {
    apiMock.updateUserProfile.mockReset().mockResolvedValue(undefined);
    useAuthStore.setState({ inviteToken: null });
  });

  it('should save the suggested name and continue', async () => {
    renderPage({ suggestedName: 'maria' });
    submit();

    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(apiMock.updateUserProfile.mock.calls[0][0]).toEqual({
      name: 'maria',
    });
  });

  it('should continue to a pending invite', async () => {
    useAuthStore.setState({ inviteToken: 'invite' });
    renderPage({ suggestedName: 'maria' });
    submit();

    expect(await screen.findByText('Invite page')).toBeInTheDocument();
  });

  it('should require a name when none is suggested', async () => {
    renderPage({ suggestedName: null });
    const input = screen.getByLabelText('auth.labels.username');
    expect(input).toHaveValue('');
    submit();

    await waitFor(() => expect(input).toBeInvalid());
    expect(apiMock.updateUserProfile).not.toHaveBeenCalled();
  });

  it('should send people who open it directly to the home page', () => {
    renderPage();

    expect(screen.getByText('Home page')).toBeInTheDocument();
  });
});
