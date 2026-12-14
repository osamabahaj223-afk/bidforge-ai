import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandMark } from '@/components/ui/BrandMark';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main id="main-content" className="min-h-dvh bg-canvas flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md text-center">
        <BrandMark className="w-10 h-10 mx-auto" />
        <p className="mt-8 text-sm font-semibold text-brand-700 nums">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">We can&rsquo;t find that page</h1>
        <p className="mt-3 text-sm text-slate-600">
          The link may be out of date, or the bid belongs to a workspace you don&rsquo;t have access to.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center h-10 px-4 rounded-control bg-brand-600 text-white text-sm font-semibold shadow-card hover:bg-brand-700 transition-colors"
          >
            Go to your bids
          </Link>
          <Link
            href="/knowledge"
            className="inline-flex items-center justify-center h-10 px-4 rounded-control border border-line-strong bg-surface text-slate-800 text-sm font-semibold shadow-card hover:bg-slate-50 transition-colors"
          >
            Open the knowledge library
          </Link>
        </div>
      </div>
    </main>
  );
}
