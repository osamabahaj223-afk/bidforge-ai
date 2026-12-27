import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { BrandMark } from '@/components/ui/BrandMark';
import { LANGUAGE_COOKIE, resolveLanguage } from '@/lib/i18n/language';
import { makeTr } from '@/lib/i18n/translate';

export const metadata: Metadata = { title: 'Page not found' };

export default async function NotFound() {
  // Same rule as the root layout: Arabic only when the Arabic switch is turned on.
  const lang = process.env.NEXT_PUBLIC_ENABLE_ARABIC !== 'false' ? resolveLanguage((await cookies()).get(LANGUAGE_COOKIE)?.value) : 'en';
  const tr = makeTr(lang);
  return (
    <main id="main-content" className="min-h-dvh bg-canvas flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md text-center">
        <BrandMark className="w-10 h-10 mx-auto" />
        <p className="mt-8 eyebrow nums">{tr('Error 404')}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-sheen">{tr('We can’t find that page')}</h1>
        <p className="mt-3 text-sm text-slate-600">
          {tr('The link may be out of date, or the bid belongs to a workspace you don’t have access to.')}
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center h-10 px-4 rounded-control accent-fill text-sm font-semibold shadow-card transition-[filter,box-shadow] hover:brightness-110 hover:shadow-glow"
          >
            {tr('Go to your bids')}
          </Link>
          <Link
            href="/knowledge"
            className="inline-flex items-center justify-center h-10 px-4 rounded-control border border-line-strong bg-surface text-slate-800 text-sm font-semibold shadow-card hover:bg-slate-50 transition-colors"
          >
            {tr('Open the knowledge library')}
          </Link>
        </div>
      </div>
    </main>
  );
}
