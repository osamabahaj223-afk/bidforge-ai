import type { NextConfig } from 'next';

const baseSecurityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  // Browsers ignore HSTS over plain HTTP, so this is harmless on http://localhost and takes
  // effect as soon as the app is served over HTTPS.
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  // Self-contained server bundle for the container image (deploy/Dockerfile).
  output: 'standalone',
  poweredByHeader: false,
  serverExternalPackages: ['pdfkit', 'exceljs', 'unpdf', 'docx', 'pg'],
  // Files read from disk at runtime that the bundler cannot discover on its own.
  outputFileTracingIncludes: {
    '/**': ['./migrations/**/*', './assets/fonts/**/*', './node_modules/pdfkit/js/data/**/*'],
  },
  async headers() {
    return [
      { source: '/(.*)', headers: baseSecurityHeaders },
      {
        // The service worker must always be fetched fresh so a new version reaches phones on the
        // next visit; it may only load scripts from this origin.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
        ],
      },
      {
        // The page CSP (with a per-request nonce) is set in src/middleware.ts. API responses are
        // data, never documents, so they get a policy that allows nothing at all.
        source: '/api/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'" },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
    ];
  },
};

export default nextConfig;
