import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import { isAppleMobile } from '@/lib/pwa-install';
import { THEME_COLORS } from '@/lib/theme';

const ROOT = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** Width and height from a PNG's IHDR chunk. */
function pngSize(rel: string): [number, number] {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

/**
 * Runs public/sw.js in a sandbox with a fake cache and network, so we can see exactly which
 * requests it answers and what it stores.
 */
function loadServiceWorker() {
  const handlers: Record<string, (event: unknown) => void> = {};
  const stored: string[] = [];
  const fetched: string[] = [];
  const cache = {
    addAll: async (urls: string[]) => void stored.push(...urls),
    put: async (req: { url: string }) => void stored.push(new URL(req.url).pathname),
  };
  const sandbox = {
    URL,
    Promise,
    self: {
      location: { origin: 'https://bidforge.example' },
      addEventListener: (type: string, fn: (event: unknown) => void) => (handlers[type] = fn),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => cache,
      match: async () => undefined,
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async (req: { url: string }) => {
      fetched.push(new URL(req.url).pathname);
      return { ok: true, type: 'basic', clone: () => ({}) };
    },
  };
  vm.runInNewContext(read('public/sw.js'), sandbox);

  async function dispatch(url: string, init: { method?: string; mode?: string } = {}) {
    let answered: Promise<unknown> | null = null;
    handlers.fetch!({
      request: { url, method: init.method ?? 'GET', mode: init.mode ?? 'no-cors' },
      respondWith: (p: Promise<unknown>) => (answered = p),
    });
    if (answered) await answered;
    await new Promise((r) => setTimeout(r, 0));
    return answered !== null;
  }
  return { handlers, stored, fetched, dispatch };
}

describe('installable app (home screen)', () => {
  it('has a manifest that phones accept for full-screen install', () => {
    const m = manifest();
    expect(m.name).toBe('BidForge AI');
    expect(m.short_name).toBe('BidForge');
    expect(m.start_url).toBe('/');
    expect(m.scope).toBe('/');
    expect(m.display).toBe('standalone');
    expect(m.theme_color).toBe(THEME_COLORS.dark);
    const sizes = (m.icons ?? []).map((i) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']));
  });

  it('ships every icon the manifest and iPhone ask for, at the stated size', () => {
    for (const icon of manifest().icons ?? []) {
      const [w, h] = pngSize(path.join('public', icon.src));
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
    expect(pngSize('src/app/apple-icon.png')).toEqual([180, 180]);
  });

  it('keeps the theme colours in step with the page background', () => {
    const css = read('src/app/globals.css');
    expect(css).toContain(`--color-canvas: ${THEME_COLORS.light};`);
    expect(css).toContain(`--color-canvas: ${THEME_COLORS.dark};`);
  });

  it('lets the service worker and manifest load under the page CSP, and keeps install files public', () => {
    const middleware = read('src/middleware.ts');
    expect(middleware).toContain("`worker-src 'self'`");
    expect(middleware).toContain("`manifest-src 'self'`");
    for (const file of ['sw.js', 'offline.html', 'manifest.webmanifest', 'icons/', 'apple-icon.png']) {
      expect(middleware).toContain(file);
    }
    const config = read('next.config.ts');
    expect(config).toMatch(/source: '\/sw\.js'[\s\S]*no-cache, no-store/);
  });

  it('offline page runs no script and promises nothing it does not do', () => {
    const html = read('public/offline.html');
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('lang="ar" dir="rtl"');
  });
});

describe('service worker never stores private data', () => {
  it('precaches only the offline page and icons', async () => {
    const sw = loadServiceWorker();
    let done: Promise<unknown> = Promise.resolve();
    sw.handlers.install!({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
    expect(sw.stored.sort()).toEqual(['/icons/icon-192.png', '/icons/icon-512.png', '/offline.html']);
  });

  it('leaves API calls and non-GET requests to the browser', async () => {
    const sw = loadServiceWorker();
    expect(await sw.dispatch('https://bidforge.example/api/bids/42')).toBe(false);
    expect(await sw.dispatch('https://bidforge.example/api/auth/session')).toBe(false);
    expect(await sw.dispatch('https://bidforge.example/bids/42', { method: 'POST', mode: 'navigate' })).toBe(false);
    expect(await sw.dispatch('https://other.example/_next/static/x.js')).toBe(false);
    expect(sw.stored).toEqual([]);
  });

  it('fetches pages live and never stores them', async () => {
    const sw = loadServiceWorker();
    expect(await sw.dispatch('https://bidforge.example/bids/42', { mode: 'navigate' })).toBe(true);
    expect(await sw.dispatch('https://bidforge.example/dashboard', { mode: 'navigate' })).toBe(true);
    expect(sw.fetched).toEqual(['/bids/42', '/dashboard']);
    expect(sw.stored).toEqual([]);
  });

  it('ignores other same-origin files such as exports and uploads', async () => {
    const sw = loadServiceWorker();
    expect(await sw.dispatch('https://bidforge.example/exports/proposal.pdf')).toBe(false);
    expect(sw.stored).toEqual([]);
  });

  it('caches only hashed build files', async () => {
    const sw = loadServiceWorker();
    expect(await sw.dispatch('https://bidforge.example/_next/static/chunks/app-1a2b.js')).toBe(true);
    expect(sw.stored).toEqual(['/_next/static/chunks/app-1a2b.js']);
  });
});

describe('install hint', () => {
  it('recognises iPhone and iPad, including iPads that say they are a Mac', () => {
    expect(isAppleMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true);
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
    expect(isAppleMobile('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5)).toBe(false);
  });
});

describe('container image', () => {
  it('ships the public folder (service worker, offline page, icons) next to the standalone server', () => {
    expect(read('deploy/Dockerfile')).toContain('COPY --from=build --chown=1001:1001 /app/public ./public');
  });
});
