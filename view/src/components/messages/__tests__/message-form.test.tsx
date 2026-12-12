import { MessageForm } from '@/components/messages/message-form';
import { useAuthStore } from '@/store/auth.store';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useParams: () => ({}),
}));

const session = vi.hoisted(() => ({ me: { id: 'alice' }, isLoggedIn: true }));
vi.mock('@/hooks/use-auth-data', () => ({ useAuthData: () => session }));
vi.mock('@/hooks/use-server-data', () => ({
  useServerData: () => ({ serverId: 'server' }),
}));
vi.mock('@/store/auth.store');
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/lib/shared.utils', () => ({
  throttle: vi.fn((fn) => fn),
  debounce: vi.fn((fn) => Object.assign(fn, { clear: vi.fn() })),
  cn: vi.fn((...args) => args.join(' ')),
  t: vi.fn((key) => key),
}));
vi.mock('@tanstack/react-query', async () => {
  const original = await vi.importActual('@tanstack/react-query');
  return {
    ...original,
    useQueryClient: () => ({
      setQueryData: vi.fn(),
    }),
    useQuery: vi.fn(() => ({ data: null, isPending: false })),
    useMutation: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  };
});

describe('MessageForm', () => {
  beforeEach(() => {
    session.me.id = 'alice';
    vi.clearAllMocks();
    vi.mocked(localStorage.getItem).mockReset();
    vi.mocked(localStorage.setItem).mockReset();
    (useAuthStore as unknown as Mock).mockReturnValue({ isLoggedIn: true });
  });

  it('isolates drafts when the channel or account changes', () => {
    const drafts = new Map<string, string>();
    vi.mocked(localStorage.setItem).mockImplementation((key, value) => {
      drafts.set(key, value);
    });
    vi.mocked(localStorage.getItem).mockImplementation(
      (key) => drafts.get(key) ?? null,
    );
    const { rerender } = render(<MessageForm channelId="1" />);
    const composer = () => screen.getByRole('textbox');
    fireEvent.change(composer(), { target: { value: 'Private draft' } });
    rerender(<MessageForm channelId="2" />);
    expect(composer()).toHaveValue('');
    session.me.id = 'bob';
    rerender(<MessageForm channelId="1" />);
    expect(composer()).toHaveValue('');
    session.me.id = 'alice';
    rerender(<MessageForm channelId="1" />);
    expect(composer()).toHaveValue('Private draft');
  });

  it('should show an image preview when an image is selected', () => {
    render(<MessageForm channelId="1" />);

    const fileInput = screen.getByTestId('image-input');
    const file = new File(['image1'], 'test1.png', { type: 'image/png' });

    fireEvent.change(fileInput, { target: { files: [file] } });

    const imagePreview = screen.getByTestId('attached-image-preview');
    expect(imagePreview).toBeInTheDocument();
  });
});
