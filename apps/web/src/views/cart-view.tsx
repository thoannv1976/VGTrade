'use client';

import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { notifyCartChanged } from '@/components/market/cart-link';
import { PageShell } from '@/components/require-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';
import { useCurrency } from '@/lib/currency';
import { fmt } from '@/lib/money';
import { useApi } from '@/lib/use-api';

export interface CartLine {
  productId: string;
  sku: string;
  quantity: number;
  companyId: string;
  name: { en: string; vi?: string };
  variant: Record<string, string> | null;
  image: string | null;
  quoteCurrency: string;
  unitPriceMinor: number;
  lineTotalMinor: number;
  issues: string[];
  display: { unitPriceMinor: number; lineTotalMinor: number };
}
interface Cart {
  displayCurrency: string;
  lines: CartLine[];
  sellers: { companyId: string; subtotalDisplayMinor: number }[];
  subtotalDisplayMinor: number;
  hasIssues: boolean;
}

export function CartView() {
  const t = useTranslations('cart');
  const { locale } = useLocale();
  const { currency } = useCurrency();
  const { call } = useAuth();
  const [country, setCountry] = useState('');
  const cart = useApi<Cart>(
    `/cart?currency=${currency}${/^[A-Z]{2}$/.test(country) ? `&country=${country}` : ''}`,
  );
  const [error, setError] = useState<unknown>();
  const name = (l: CartLine) => (locale === 'vi' ? l.name.vi || l.name.en : l.name.en);
  const money = (m: number) => fmt(m, currency, locale);

  async function setQty(l: CartLine, q: number) {
    setError(undefined);
    try {
      await call(`/cart/items/${l.productId}/${encodeURIComponent(l.sku)}`, {
        method: q ? 'PATCH' : 'DELETE',
        body: q ? JSON.stringify({ quantity: q }) : undefined,
      });
      await cart.reload();
      notifyCartChanged();
    } catch (err) {
      setError(err);
    }
  }

  const lines = cart.data?.lines ?? [];
  return (
    <PageShell title={t('title')}>
      <ApiErrorAlert error={error ?? cart.error} />
      {cart.data && !lines.length ? (
        <div className="space-y-3">
          <p className="text-muted-foreground">{t('empty')}</p>
          <Button nativeButton={false} render={<Link href="/products" />}>
            {t('browse')}
          </Button>
        </div>
      ) : null}
      {lines.length ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            <label className="flex items-center gap-2 text-sm">
              {t('destination')}
              <Input
                value={country}
                onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))}
                placeholder="US"
                className="w-20 uppercase"
              />
            </label>
            {lines.map((l) => (
              <Card key={`${l.productId}-${l.sku}`}>
                <CardContent className="flex flex-wrap items-center gap-4 pt-6">
                  {l.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset
                    <img src={l.image} alt="" className="size-16 rounded object-cover" />
                  ) : (
                    <div className="size-16 rounded bg-slate-100" />
                  )}
                  <div className="min-w-48 flex-1">
                    <Link href={`/products/${l.productId}`} className="font-medium hover:underline">
                      {name(l)}
                    </Link>
                    <p className="font-mono text-xs text-muted-foreground">
                      {l.sku}
                      {l.variant ? ` · ${Object.values(l.variant).join(' · ')}` : ''}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {l.issues.map((i) => (
                        <Badge key={i} variant="destructive">
                          {t(`issues.${i}` as 'issues.UNAVAILABLE')}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <Input
                    type="number"
                    min={1}
                    defaultValue={l.quantity}
                    key={`${l.sku}-${l.quantity}`}
                    onBlur={(e) =>
                      Number(e.target.value) !== l.quantity &&
                      void setQty(l, Math.max(1, Number(e.target.value)))
                    }
                    className="w-24"
                    aria-label={t('quantity')}
                  />
                  <div className="w-36 text-right text-sm">
                    <div>
                      {money(l.display.unitPriceMinor)} × {l.quantity}
                    </div>
                    <div className="font-semibold">{money(l.display.lineTotalMinor)}</div>
                    {l.quoteCurrency !== currency ? (
                      <div className="text-xs text-muted-foreground">
                        {fmt(l.lineTotalMinor, l.quoteCurrency, locale)}
                      </div>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('remove')}
                    onClick={() => void setQty(l, 0)}
                  >
                    <Trash2 />
                  </Button>
                </CardContent>
              </Card>
            ))}
            <p className="text-xs text-muted-foreground">{t('tierHint')}</p>
          </div>
          <Card className="h-fit">
            <CardContent className="space-y-3 pt-6">
              <div className="flex justify-between text-lg font-semibold">
                <span>{t('subtotal')}</span>
                <span>{money(cart.data!.subtotalDisplayMinor)}</span>
              </div>
              <Button className="w-full" nativeButton={false} render={<Link href="/checkout" />}>
                {t('checkout')}
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </PageShell>
  );
}
