import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, resolveTheme } from '@/lib/theme';

describe('theme', () => {
  it('defaults to the night theme', () => {
    expect(DEFAULT_THEME).toBe('dark');
    expect(resolveTheme(undefined)).toBe('dark');
    expect(resolveTheme(null)).toBe('dark');
  });

  it('keeps an explicit choice', () => {
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
  });

  it('ignores anything else in the cookie', () => {
    expect(resolveTheme('LIGHT')).toBe('dark');
    expect(resolveTheme('"><script>')).toBe('dark');
  });
});
