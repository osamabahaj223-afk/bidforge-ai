import { NextResponse, type NextRequest } from 'next/server';

/**
 * Per-request Content-Security-Policy for pages.
 *
 * Scripts run only if they carry this request's nonce (Next.js adds it to its own scripts when it
 * sees the policy on the request). There is no 'unsafe-inline' and no 'unsafe-eval' for scripts in
 * production, so markup injected into a page cannot execute. Inline *styles* stay allowed because
 * the proposal preview renders server-built, escaped HTML that uses style attributes.
 *
 * API routes get a static deny-all policy from next.config.ts instead.
 */
export function middleware(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const isDev = process.env.NODE_ENV !== 'production';

  const csp = [
    `default-src 'self'`,
    // 'unsafe-eval' is needed only by the development bundler (React Refresh).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `font-src 'self' data:`,
    `connect-src 'self'`,
    // The installable app: its service worker (public/sw.js) and manifest come from this origin only.
    `worker-src 'self'`,
    `manifest-src 'self'`,
    `object-src 'none'`,
    `frame-ancestors 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    // Pages only: skip API routes, build assets, static and install files; skip router prefetches.
    {
      source: '/((?!api/|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icons/|sw.js|offline.html|manifest.webmanifest).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
