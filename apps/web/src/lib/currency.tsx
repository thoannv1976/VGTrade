'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export const DISPLAY_CURRENCIES = [
  'USD',
  'EUR',
  'JPY',
  'KRW',
  'CNY',
  'GBP',
  'AUD',
  'SGD',
  'THB',
  'CAD',
  'AED',
  'VND',
] as const;
const KEY = 'vgtrade.currency';

const Ctx = createContext<{ currency: string; setCurrency: (c: string) => void }>({
  currency: 'USD',
  setCurrency: () => undefined,
});

/** Display currency chosen by the buyer (prices are converted server-side; the quote currency stays the seller's). */
export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [currency, setState] = useState('USD');
  useEffect(() => {
    const stored = window.localStorage.getItem(KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only preference, read after hydration
    if (stored && (DISPLAY_CURRENCIES as readonly string[]).includes(stored)) setState(stored);
  }, []);
  const setCurrency = useCallback((c: string) => {
    window.localStorage.setItem(KEY, c);
    setState(c);
  }, []);
  const value = useMemo(() => ({ currency, setCurrency }), [currency, setCurrency]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCurrency() {
  return useContext(Ctx);
}
