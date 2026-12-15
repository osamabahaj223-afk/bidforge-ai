import type { AppLanguage } from './dictionary';

/** Remembers the screen language for pages shown before sign-in (and the first paint after). */
export const LANGUAGE_COOKIE = 'bf_lang';

export function resolveLanguage(value: string | null | undefined): AppLanguage {
  return value === 'ar' ? 'ar' : 'en';
}
