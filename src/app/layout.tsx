import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { THEME_COOKIE, resolveTheme } from '@/lib/theme';
import { LANGUAGE_COOKIE, resolveLanguage } from '@/lib/i18n/language';
import { makeTr } from '@/lib/i18n/translate';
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
};

// The CSP middleware issues a per-request script nonce, so nothing may be prerendered.
export const dynamic = 'force-dynamic';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#05090d',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Night is the default look; a person's choice is kept in a cookie so the server renders it
  // straight away, with no flash of the other theme.
  const jar = await cookies();
  const theme = resolveTheme(jar.get(THEME_COOKIE)?.value);
  // The last chosen language is kept in a cookie too, so Arabic pages arrive right to left.
  const lang = process.env.NEXT_PUBLIC_ENABLE_ARABIC === 'false' ? 'en' : resolveLanguage(jar.get(LANGUAGE_COOKIE)?.value);
  const tr = makeTr(lang);
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} data-scroll-behavior="smooth" data-theme={theme}>
      <body className="min-h-dvh antialiased">
        <a href="#main-content" className="skip-link">
          {tr('Skip to main content')}
        </a>
        {children}
      </body>
    </html>
  );
}
