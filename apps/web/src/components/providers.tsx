'use client';

import { Toaster } from '@/components/ui/sonner';
import { LocaleProvider } from '@/i18n/locale-provider';
import { AuthProvider } from '@/lib/auth-context';
import { CurrencyProvider } from '@/lib/currency';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <LocaleProvider>
      <AuthProvider>
        <CurrencyProvider>{children}</CurrencyProvider>
        <Toaster richColors position="top-right" />
      </AuthProvider>
    </LocaleProvider>
  );
}
