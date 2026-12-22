/** Colour theme for the workspace. Night ("dark") is the default look. */
export type Theme = 'dark' | 'light';

export const THEME_COOKIE = 'bf_theme';
export const DEFAULT_THEME: Theme = 'dark';

/**
 * Page background of each theme (globals.css --color-canvas). Phones paint their status bar and an
 * installed app's title bar in this colour, so it follows the chosen theme.
 */
export const THEME_COLORS: Record<Theme, string> = { dark: '#0a111e', light: '#f3f4f1' };

/** Any value other than an explicit "light" or "dark" falls back to the default. */
export function resolveTheme(value: string | null | undefined): Theme {
  return value === 'light' || value === 'dark' ? value : DEFAULT_THEME;
}

/**
 * Apply a theme in the browser and remember it for a year. The cookie is not a secret and is
 * read only to pick the theme, so it is not HttpOnly; SameSite=Lax keeps it first-party.
 */
export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', THEME_COLORS[theme]));
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${THEME_COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}
