'use client';

import { NextIntlClientProvider } from 'next-intl';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import en from './messages/en.json';
import vi from './messages/vi.json';

export const LOCALES = ['en', 'vi'] as const;
export type AppLocale = (typeof LOCALES)[number];
const MESSAGES: Record<AppLocale, typeof en> = { en, vi };
const STORAGE_KEY = 'vgtrade.locale';

const LocaleContext = createContext<{ locale: AppLocale; setLocale: (l: AppLocale) => void }>({
  locale: 'en',
  setLocale: () => undefined,
});

export function useLocale() {
  return useContext(LocaleContext);
}

/**
 * UI language for the app centers (EN default for international users, VI for Vietnamese
 * browsers). Product content translations are stored per document (phase 3–4).
 */
export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>('en');

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY) as AppLocale | null;
    const initial =
      stored && LOCALES.includes(stored)
        ? stored
        : navigator.language.startsWith('vi')
          ? 'vi'
          : 'en';
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only preference, read after hydration
    setLocaleState(initial);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((l: AppLocale) => {
    window.localStorage.setItem(STORAGE_KEY, l);
    setLocaleState(l);
  }, []);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return (
    <LocaleContext.Provider value={value}>
      <NextIntlClientProvider
        locale={locale}
        messages={MESSAGES[locale]}
        timeZone="Asia/Ho_Chi_Minh"
      >
        {children}
      </NextIntlClientProvider>
    </LocaleContext.Provider>
  );
}
