'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n';

/**
 * Last-resort boundary: replaces the root layout when it fails, so it cannot rely on
 * globals.css having loaded. Styles are inline on purpose.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { tr } = useI18n();
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#05090d',
          color: '#ebeff4',
          colorScheme: 'dark',
          fontFamily: '"Segoe UI", system-ui, -apple-system, Tahoma, Arial, sans-serif',
          padding: '1.5rem',
        }}
      >
        <main role="alert" style={{ maxWidth: '28rem', textAlign: 'center' }}>
          <title>{tr('Something went wrong · BidForge AI')}</title>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 600, margin: 0 }}>{tr('BidForge AI failed to load')}</h1>
          <p style={{ fontSize: '0.875rem', color: '#a6b2c1', lineHeight: 1.6, marginTop: '0.75rem' }}>
            {tr('Something went wrong on our side. Your saved work is not affected. Try again, and if it keeps happening give your administrator the reference below.')}
          </p>
          {error.digest && (
            <p style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '0.75rem', color: '#92a0b2' }}>
              {tr('Reference:')} {error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={() => reset()}
            style={{
              marginTop: '1.5rem',
              height: '2.5rem',
              padding: '0 1rem',
              borderRadius: '0.625rem',
              border: 0,
              background: 'linear-gradient(120deg, #6ab0ff, #43e3d2)',
              color: '#03101a',
              fontSize: '0.875rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {tr('Try again')}
          </button>
        </main>
      </body>
    </html>
  );
}
