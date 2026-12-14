'use client';

import React from 'react';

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
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f4f6f9',
          color: '#0f172a',
          fontFamily: '"Segoe UI", system-ui, -apple-system, Tahoma, Arial, sans-serif',
          padding: '1.5rem',
        }}
      >
        <main role="alert" style={{ maxWidth: '28rem', textAlign: 'center' }}>
          <title>Something went wrong · BidForge AI</title>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 600, margin: 0 }}>BidForge AI failed to load</h1>
          <p style={{ fontSize: '0.875rem', color: '#475569', lineHeight: 1.6, marginTop: '0.75rem' }}>
            Something went wrong on our side. Your saved work is not affected. Try again, and if it keeps
            happening give your administrator the reference below.
          </p>
          {error.digest && (
            <p style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '0.75rem', color: '#334155' }}>
              Reference: {error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={() => reset()}
            style={{
              marginTop: '1.5rem',
              height: '2.5rem',
              padding: '0 1rem',
              borderRadius: '0.5rem',
              border: 0,
              background: '#33599a',
              color: '#ffffff',
              fontSize: '0.875rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
