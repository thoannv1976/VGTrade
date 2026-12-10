'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth-context';
import { DISPLAY_CURRENCIES } from '@/lib/currency';
import { useApi } from '@/lib/use-api';

interface Rates {
  rates: Record<string, number>;
  source: string;
  updatedAt: string | null;
  simulated: boolean;
}

const fromScaled = (v: number | undefined) => (v === undefined ? '' : String(v / 1_000_000));

/** AD26 – exchange rates. Lecturers/admins can use them as a simulation lever. */
export function FxEditor() {
  const t = useTranslations('fx');
  const format = useFormatter();
  const { call } = useAuth();
  const fx = useApi<Rates>('/public/exchange-rates');
  const [error, setError] = useState<unknown>();
  if (!fx.data) return <ApiErrorAlert error={fx.error} />;

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {t('title')}{' '}
          {fx.data.simulated ? <Badge variant="secondary">{t('simulated')}</Badge> : null}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t('help')}</p>
        <p className="text-xs text-muted-foreground">
          {fx.data.source}
          {fx.data.updatedAt
            ? ` · ${t('updated')} ${format.dateTime(new Date(fx.data.updatedAt), { dateStyle: 'medium', timeStyle: 'short' })}`
            : ''}
        </p>
      </CardHeader>
      <CardContent>
        <form
          key={fx.data.updatedAt ?? 'default'}
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const rates = Object.fromEntries(
              DISPLAY_CURRENCIES.filter((c) => c !== 'USD')
                .map((c) => [c, String(f.get(c) ?? '').trim()])
                .filter(([, v]) => v),
            );
            setError(undefined);
            try {
              await call('/admin/exchange-rates', {
                method: 'PUT',
                body: JSON.stringify({ rates, source: f.get('source') || 'manual' }),
              });
              toast.success(t('save'));
              await fx.reload();
            } catch (err) {
              setError(err);
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {DISPLAY_CURRENCIES.filter((c) => c !== 'USD').map((c) => (
              <label key={c} className="text-sm">
                1 USD = … {c}
                <Input
                  name={c}
                  inputMode="decimal"
                  defaultValue={fromScaled(fx.data!.rates[c])}
                  className="mt-1"
                />
              </label>
            ))}
          </div>
          <label className="block text-sm">
            {t('source')}
            <Input name="source" defaultValue={fx.data.source} className="mt-1 max-w-xl" />
          </label>
          <ApiErrorAlert error={error} />
          <Button type="submit">{t('save')}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
