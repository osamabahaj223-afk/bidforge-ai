'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { BrandMark } from '@/components/ui/BrandMark';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/lib/i18n';

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { tr } = useI18n();
  useEffect(() => {
    // Details stay in the server log; the browser console only gets the reference.
    console.error('Route error', error.digest ?? error.name);
  }, [error]);

  return (
    <main id="main-content" className="min-h-dvh bg-canvas flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md text-center" role="alert">
        <BrandMark className="w-10 h-10 mx-auto" />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight text-sheen">{tr('This page failed to load')}</h1>
        <p className="mt-3 text-sm text-slate-600">
          {tr('Something went wrong on our side. Your saved work is not affected. Try again, and if it keeps happening give your administrator the reference below.')}
        </p>
        {error.digest && (
          <p className="mt-4 inline-block rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-700">
            {tr('Reference:')} {error.digest}
          </p>
        )}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button variant="primary" onClick={() => reset()}>
            {tr('Try again')}
          </Button>
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center h-10 px-4 rounded-control border border-line-strong bg-surface text-slate-800 text-sm font-semibold shadow-card hover:bg-slate-50 transition-colors"
          >
            {tr('Go to your bids')}
          </Link>
        </div>
      </div>
    </main>
  );
}
