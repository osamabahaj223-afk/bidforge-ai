import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAV_COOKIE, resolveNavMode } from '@/lib/nav';

const root = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('side menu width', () => {
  it('is expanded unless the cookie says collapsed', () => {
    expect(resolveNavMode('collapsed')).toBe('collapsed');
    expect(resolveNavMode('expanded')).toBe('expanded');
    expect(resolveNavMode(undefined)).toBe('expanded');
    expect(resolveNavMode('anything')).toBe('expanded');
  });

  it('is rendered by the server from the cookie, so the menu never jumps on load', () => {
    const layout = read('src/app/layout.tsx');
    expect(NAV_COOKIE).toBe('bf_nav');
    expect(layout).toContain('jar.get(NAV_COOKIE)');
    expect(layout).toContain('data-nav={nav}');
    expect(read('src/app/globals.css')).toContain('html[data-nav="collapsed"] .app-shell');
  });
});

describe('main menu', () => {
  const shell = read('src/components/AppShell.tsx');

  it('links every main area, so none is hidden behind the account menu', () => {
    for (const href of ['/dashboard', '/tenders', '/ai', '/knowledge', '/suppliers', '/compliance', '/admin', '/account']) {
      expect(shell, href).toContain(`href: '${href}'`);
    }
  });

  it('keeps sign out and the install item', () => {
    expect(shell).toContain('handleLogout');
    expect(shell).toContain('<InstallAppMenuItem');
  });

  it('folds to icons on the bid page', () => {
    expect(read('src/app/bids/[id]/page.tsx')).toContain('<AppShell session={session} compactNav>');
  });
});
