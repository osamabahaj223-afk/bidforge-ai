import React from 'react';
import { cx } from './cx';

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('animate-pulse rounded-md bg-slate-200/80', className)} />;
}

/** Page-level placeholder used by route `loading.tsx` files; mirrors the real page layout. */
export function PageSkeleton({ variant = 'list' }: { variant?: 'list' | 'workspace' }) {
  return (
    <div className="min-h-dvh bg-canvas" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="h-14 bg-surface border-b border-line" />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        {variant === 'workspace' ? (
          <>
            <Skeleton className="h-24 w-full rounded-card" />
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Skeleton className="h-80 rounded-card" />
              <Skeleton className="h-80 rounded-card lg:col-span-2" />
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Skeleton className="h-24 rounded-card" />
              <Skeleton className="h-24 rounded-card" />
              <Skeleton className="h-24 rounded-card" />
            </div>
            <div className="space-y-3">
              <Skeleton className="h-16 rounded-card" />
              <Skeleton className="h-16 rounded-card" />
              <Skeleton className="h-16 rounded-card" />
              <Skeleton className="h-16 rounded-card" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
