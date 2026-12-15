'use client';

import { useI18n } from '@/lib/i18n';
import { hasArabic } from '@/lib/i18n/translate';

/**
 * Shows a runtime English label (a status, a role) in the reader's language when the
 * catalogue knows it, and as written otherwise. Usable from server components.
 */
export function T({ children, contextKey }: { children: string; contextKey?: string }) {
  const { tr, lang } = useI18n();
  // A context key ("status.open") picks the right sense of a short word that has two meanings.
  if (lang === 'ar' && contextKey && hasArabic(contextKey)) return <>{tr(contextKey)}</>;
  return <>{tr(children)}</>;
}
