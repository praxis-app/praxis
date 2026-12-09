import { ThemeProvider } from '@/components/theme/theme-provider';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const DARK_THEME_COLOR = '#1a1a1e';
const LIGHT_THEME_COLOR = '#ffffff';

const setSystemPrefersDark = (prefersDark: boolean) => {
  vi.mocked(window.matchMedia).mockImplementation((query) => ({
    matches: prefersDark,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
};

const themeColor = () =>
  document
    .querySelector('meta[name="theme-color"]')
    ?.getAttribute('content');

describe('ThemeProvider browser theme color', () => {
  beforeEach(() => {
    document.head.innerHTML = `<meta name="theme-color" content="${LIGHT_THEME_COLOR}" />`;
  });

  it.each([
    ['dark', false, DARK_THEME_COLOR],
    ['light', true, LIGHT_THEME_COLOR],
    ['system', true, DARK_THEME_COLOR],
  ])(
    'uses the %s theme color when the system prefers dark is %s',
    (theme, prefersDark, expected) => {
      vi.mocked(localStorage.getItem).mockReturnValue(theme);
      setSystemPrefersDark(prefersDark);

      render(<ThemeProvider>content</ThemeProvider>);

      expect(themeColor()).toBe(expected);
    },
  );
});
