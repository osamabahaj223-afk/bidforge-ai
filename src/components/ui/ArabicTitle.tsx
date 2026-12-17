'use client';

import { useI18n } from '@/lib/i18n';

/**
 * Small Arabic subtitle under an English title. In Arabic mode the title itself
 * is already Arabic, so the subtitle is hidden to avoid saying the same thing twice.
 */
export function ArabicTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  const { lang } = useI18n();
  if (lang === 'ar') return null;
  return (
    <span dir="rtl" lang="ar" className={className ?? 'block text-xs font-normal text-slate-500'}>
      {children}
    </span>
  );
}
