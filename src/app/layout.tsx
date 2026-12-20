import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { THEME_COOKIE, resolveTheme } from '@/lib/theme';
// One bundled typeface for Latin and Arabic (IBM Plex Sans Arabic, SIL OFL). Served from this app.
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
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
  themeColor: '#0a111e',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Night is the default look; a person's choice is kept in a cookie so the server renders it
  // straight away, with no flash of the other theme.
  const theme = resolveTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" dir="ltr" data-scroll-behavior="smooth" data-theme={theme}>
      <body className="min-h-dvh antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
