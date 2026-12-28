import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { THEME_COLORS, THEME_COOKIE, resolveTheme } from '@/lib/theme';
// One bundled typeface for Latin and Arabic (IBM Plex Sans Arabic, SIL OFL). Served from this app.
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import { LANGUAGE_COOKIE, resolveLanguage } from '@/lib/i18n/language';
import { NAV_COOKIE, resolveNavMode } from '@/lib/nav';
import { makeTr } from '@/lib/i18n/translate';
import { ServiceWorkerRegistration } from '@/components/ServiceWorkerRegistration';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'BidForge AI — Governed proposal and tender workspace',
    template: '%s · BidForge AI',
  },
  description:
    'Turn tender documents and approved company knowledge into sourced technical and commercial proposals, ready for human review. Requirement traceability, server-side SAR estimation and approval-gated export.',
  applicationName: 'BidForge AI',
  // A private, authenticated workspace: keep it out of search indexes.
  robots: { index: false, follow: false },
  // Opened from an iPhone or iPad home screen, the app runs full screen with its own short name.
  appleWebApp: { capable: true, title: 'BidForge', statusBarStyle: 'black' },
  formatDetection: { telephone: false },
};

// The CSP middleware issues a per-request script nonce, so nothing may be prerendered.
export const dynamic = 'force-dynamic';

// The phone's status bar (and an installed app's title bar) takes the colour of the chosen theme.
export async function generateViewport(): Promise<Viewport> {
  const jar = await cookies();
  return {
    width: 'device-width',
    initialScale: 1,
    themeColor: THEME_COLORS[resolveTheme(jar.get(THEME_COOKIE)?.value)],
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Night is the default look; a person's choice is kept in a cookie so the server renders it
  // straight away, with no flash of the other theme.
  const jar = await cookies();
  const theme = resolveTheme(jar.get(THEME_COOKIE)?.value);
  // The last chosen language is kept in a cookie too, so Arabic pages arrive right to left.
  const lang = process.env.NEXT_PUBLIC_ENABLE_ARABIC !== 'false' ? resolveLanguage(jar.get(LANGUAGE_COOKIE)?.value) : 'en';
  const tr = makeTr(lang);
  // Whether the side rail is folded down to icons, also from a cookie, so it never jumps on load.
  const nav = resolveNavMode(jar.get(NAV_COOKIE)?.value);
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} data-scroll-behavior="smooth" data-theme={theme} data-nav={nav}>
      <body className="min-h-dvh antialiased">
        <a href="#main-content" className="skip-link">
          {tr('Skip to main content')}
        </a>
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
