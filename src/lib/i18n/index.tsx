'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { DICTIONARY, type AppLanguage, type TranslationBundle } from './dictionary';

interface I18nContextValue {
  lang: AppLanguage;
  dir: 'ltr' | 'rtl';
  t: TranslationBundle;
  setLanguage: (next: AppLanguage) => Promise<void>;
  toggleLanguage: () => Promise<void>;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  dir: 'ltr',
  t: DICTIONARY.en,
  setLanguage: async () => {},
  toggleLanguage: async () => {},
});

export const ARABIC_UI_ENABLED = process.env.NEXT_PUBLIC_ENABLE_ARABIC === 'true';

export function I18nProvider({
  initialLanguage = 'en',
  children,
}: {
  initialLanguage?: AppLanguage;
  children: React.ReactNode;
}) {
  const [lang, setLang] = useState<AppLanguage>(ARABIC_UI_ENABLED ? initialLanguage : 'en');

  useEffect(() => {
    const dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
  }, [lang]);

  const setLanguage = useCallback(async (next: AppLanguage) => {
    setLang(next);
    try {
      await fetch('/api/account/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferredLanguage: next }),
      });
    } catch {
      // Keep client-side language state intact even if persistence request fails offline
    }
  }, []);

  const toggleLanguage = useCallback(async () => {
    await setLanguage(lang === 'en' ? 'ar' : 'en');
  }, [lang, setLanguage]);

  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const t = (lang === 'ar' ? DICTIONARY.ar : DICTIONARY.en) as TranslationBundle;

  return (
    <I18nContext.Provider value={{ lang, dir, t, setLanguage, toggleLanguage }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
