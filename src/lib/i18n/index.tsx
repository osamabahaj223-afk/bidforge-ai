'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DICTIONARY, type AppLanguage, type TranslationBundle } from './dictionary';
import { formatCount, makeTr, translateDynamic, type TrFunction } from './translate';
import { LANGUAGE_COOKIE } from './language';

export { LANGUAGE_COOKIE, resolveLanguage } from './language';
export type { AppLanguage } from './dictionary';
export type { TrFunction, TrArg } from './translate';

interface I18nContextValue {
  lang: AppLanguage;
  dir: 'ltr' | 'rtl';
  t: TranslationBundle;
  /** Screen text: tr('English text') or tr('{0} items', n). Arabic from the catalogue. */
  tr: TrFunction;
  /** Arabic for text the server built (labels, alerts, summaries); unknown text is left as is. */
  trDynamic: (text: string | null | undefined) => string;
  /** A count written the way the language writes it (Arabic-Indic digits in Arabic). */
  num: (n: number | string) => string;
  /** Picks the Arabic text in Arabic mode when one exists, else the English text. */
  bi: (en: string, ar: string | null | undefined) => string;
  setLanguage: (next: AppLanguage) => Promise<void>;
  toggleLanguage: () => Promise<void>;
}

const EN_TR = makeTr('en');
const AR_TR = makeTr('ar');

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  dir: 'ltr',
  t: DICTIONARY.en,
  tr: EN_TR,
  trDynamic: (text) => text ?? '',
  num: (n) => formatCount(n, 'en'),
  bi: (en) => en,
  setLanguage: async () => {},
  toggleLanguage: async () => {},
});

/**
 * The English/Arabic switch shows on every screen. Build with NEXT_PUBLIC_ENABLE_ARABIC=false to hide it
 * and keep the screens in English (Arabic and bilingual proposal documents work either way).
 */
export const ARABIC_UI_ENABLED = process.env.NEXT_PUBLIC_ENABLE_ARABIC !== 'false';

function rememberLanguage(lang: AppLanguage): void {
  if (typeof document === 'undefined') return;
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${LANGUAGE_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function I18nProvider({
  initialLanguage = 'en',
  persist = true,
  children,
}: {
  initialLanguage?: AppLanguage;
  /** Save the choice on the signed-in account (off on the sign-in page). */
  persist?: boolean;
  children: React.ReactNode;
}) {
  const [lang, setLang] = useState<AppLanguage>(ARABIC_UI_ENABLED ? initialLanguage : 'en');

  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    rememberLanguage(lang);
  }, [lang]);

  const setLanguage = useCallback(
    async (next: AppLanguage) => {
      setLang(next);
      if (!persist) return;
      try {
        await fetch('/api/account/preferences', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preferredLanguage: next }),
        });
      } catch {
        // Keep client-side language state intact even if persistence request fails offline
      }
    },
    [persist]
  );

  const toggleLanguage = useCallback(async () => {
    await setLanguage(lang === 'en' ? 'ar' : 'en');
  }, [lang, setLanguage]);

  const value = useMemo<I18nContextValue>(() => {
    const isAr = lang === 'ar';
    return {
      lang,
      dir: isAr ? 'rtl' : 'ltr',
      t: (isAr ? DICTIONARY.ar : DICTIONARY.en) as TranslationBundle,
      tr: isAr ? AR_TR : EN_TR,
      trDynamic: (text) => (text ? (isAr ? translateDynamic(text) : text) : ''),
      num: (n) => formatCount(n, lang),
      bi: (en, ar) => (isAr && ar ? ar : en),
      setLanguage,
      toggleLanguage,
    };
  }, [lang, setLanguage, toggleLanguage]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
