/**
 * Whether the side rail of the app shell is folded down to icons. Kept in a cookie so the server
 * renders the chosen width straight away (globals.css reads <html data-nav>).
 */
export type NavMode = 'expanded' | 'collapsed';

export const NAV_COOKIE = 'bf_nav';

export function resolveNavMode(value: string | null | undefined): NavMode {
  return value === 'collapsed' ? 'collapsed' : 'expanded';
}

/** Remember the rail's width for a year and apply it to the page. Not a secret, so not HttpOnly. */
export function applyNavMode(mode: NavMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.nav = mode;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${NAV_COOKIE}=${mode}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}
