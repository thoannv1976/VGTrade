'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { notifyCartChanged } from '@/components/market/cart-link';
import { PageShell } from '@/components/require-auth';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';
import { DISPLAY_CURRENCIES, useCurrency } from '@/lib/currency';
import { fmt } from '@/lib/money';

interface Quote {
  currency: string;
  totalMinor: number;
  sellers: {
    companyId: string;
    subtotalMinor: number;
    discountMinor: number;
    voucher: { code: string } | null;
    shippingMinor: number;
    totalMinor: number;
    shipping: { carrier: string; transitDays: number };
    lines: {
      productId: string;
      sku: string;
      quantity: number;
      name: { en: string; vi?: string };
    }[];
  }[];
  issues: { sku: string; issues: string[] }[];
  voucherIssues: { code: string; reason: string }[];
  fx: { simulated: boolean; source: string };
}

const FIELDS = [
  'fullName',
  'company',
  'line1',
  'line2',
  'city',
  'region',
  'postalCode',
  'country',
  'phone',
  'email',
] as const;
const METHODS = ['SIMULATED_CARD', 'SIMULATED_BANK_TRANSFER', 'PAYPAL_SANDBOX'] as const;

export function CheckoutView() {
  const t = useTranslations('checkout');
  const tc = useTranslations('cart');
  const tm = useTranslations('mkt');
  const { locale } = useLocale();
  const { me, call } = useAuth();
  const { currency } = useCurrency();
  const router = useRouter();
  const [addr, setAddr] = useState<Record<string, string>>({
    country: 'US',
    email: me?.email ?? '',
    fullName: me?.fullName ?? '',
  });
  const [method, setMethod] = useState<'STANDARD' | 'EXPRESS'>('STANDARD');
  const [payMethod, setPayMethod] = useState<string>('SIMULATED_CARD');
  const [payCurrency, setPayCurrency] = useState(currency);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const idem = useRef('');

  useEffect(() => {
    if (!/^[A-Z]{2}$/.test(addr.country ?? '')) return;
    call<Quote>(
      `/checkout/quote?country=${addr.country}&shippingMethod=${method}&paymentCurrency=${payCurrency}&vouchers=${encodeURIComponent(codes.join(','))}`,
    )
      .then((q) => {
        setQuote(q);
        setError(undefined);
      })
      .catch(setError);
  }, [addr.country, method, payCurrency, codes, call]);

  const money = (m: number) => fmt(m, payCurrency, locale);

  async function place() {
    setBusy(true);
    setError(undefined);
    // one key per attempt: a double click or network retry cannot create two checkouts
    if (!idem.current)
      idem.current = `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      const body = {
        address: Object.fromEntries(Object.entries(addr).filter(([, v]) => v)),
        shippingMethod: method,
        paymentMethod: payMethod,
        paymentCurrency: payCurrency,
        // refused codes are shown to the buyer and left out, so the total is the one on screen
        voucherCodes: codes.filter((c) => quote?.sellers.some((s) => s.voucher?.code === c)),
      };
      const res = await call<{ payment: { id: string }; groupId: string }>('/checkout', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'Idempotency-Key': idem.current },
      });
      notifyCartChanged();
      router.push(`/checkout/pay/${res.payment.id}`);
    } catch (err) {
      setError(err);
      idem.current = '';
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell title={t('title')}>
      <Alert className="mb-4">
        <AlertDescription>{t('simulatedNotice')}</AlertDescription>
      </Alert>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('address')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              {FIELDS.map((f) => (
                <label
                  key={f}
                  className={`text-sm ${f === 'line1' || f === 'line2' ? 'md:col-span-2' : ''}`}
                >
                  {t(f)}
                  <Input
                    value={addr[f] ?? ''}
                    onChange={(e) =>
                      setAddr({
                        ...addr,
                        [f]:
                          f === 'country'
                            ? e.target.value.toUpperCase().slice(0, 2)
                            : e.target.value,
                      })
                    }
                    className={`mt-1 ${f === 'country' ? 'uppercase' : ''}`}
                  />
                </label>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('shipping')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(['STANDARD', 'EXPRESS'] as const).map((m) => (
                <label key={m} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="ship"
                    checked={method === m}
                    onChange={() => setMethod(m)}
                  />
                  {t(m)}
                </label>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('payment')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {METHODS.map((m) => (
                <label key={m} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="pay"
                    checked={payMethod === m}
                    onChange={() => setPayMethod(m)}
                  />
                  {t(`methods.${m}`)}
                </label>
              ))}
              <label className="flex items-center gap-2 pt-2">
                {t('paymentCurrency')}
                <select
                  value={payCurrency}
                  onChange={(e) => setPayCurrency(e.target.value)}
                  className="h-9 rounded-md border bg-white px-2"
                >
                  {DISPLAY_CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </CardContent>
          </Card>
        </div>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">{t('orderSummary')}</CardTitle>
            <p className="text-xs text-muted-foreground">{t('perSeller')}</p>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {quote?.sellers.map((s, i) => (
              <div key={s.companyId} className="rounded-md border p-3">
                <p className="font-medium">
                  #{i + 1} · {s.lines.map((l) => `${l.quantity}× ${l.sku}`).join(', ')}
                </p>
                <div className="mt-1 flex justify-between">
                  <span>{tc('subtotal')}</span>
                  <span>{money(s.subtotalMinor)}</span>
                </div>
                {s.voucher ? (
                  <div className="flex justify-between">
                    <span>
                      {tm('discount')} ({s.voucher.code})
                    </span>
                    <span>−{money(s.discountMinor)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between">
                  <span>
                    {t('shippingFee')} ({s.shipping.carrier},{' '}
                    {t('transit', { days: s.shipping.transitDays })})
                  </span>
                  <span>{money(s.shippingMinor)}</span>
                </div>
              </div>
            ))}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const c = code.trim().toUpperCase();
                if (c && !codes.includes(c)) setCodes([...codes, c]);
                setCode('');
              }}
            >
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={tm('voucherCode')}
                aria-label={tm('voucherCode')}
                className="uppercase"
              />
              <Button type="submit" variant="outline" disabled={!code.trim()}>
                {tm('apply')}
              </Button>
            </form>
            {quote?.voucherIssues.map((v) => (
              <p
                key={v.code}
                className="flex items-center justify-between text-xs text-destructive"
              >
                <span>
                  {v.code}: {tm(`voucherIssues.${v.reason}`)}
                </span>
                <button
                  type="button"
                  aria-label={`${tm('cancel')} ${v.code}`}
                  onClick={() => setCodes(codes.filter((c) => c !== v.code))}
                >
                  ✕
                </button>
              </p>
            ))}
            {quote ? (
              <div className="flex justify-between text-lg font-semibold">
                <span>{tc('total')}</span>
                <span>{money(quote.totalMinor)}</span>
              </div>
            ) : null}
            {quote?.issues.length ? (
              <ul className="text-xs text-destructive">
                {quote.issues.map((i) => (
                  <li key={i.sku}>
                    {i.sku}:{' '}
                    {i.issues.map((x) => tc(`issues.${x}` as 'issues.UNAVAILABLE')).join(', ')}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-xs text-muted-foreground">{t('duties')}</p>
            {quote ? (
              <p className="text-xs text-muted-foreground">
                {t('rateNote', {
                  source: quote.fx.simulated ? 'simulated reference' : quote.fx.source,
                })}
              </p>
            ) : null}
            <ApiErrorAlert error={error} />
            <Button
              className="w-full"
              disabled={busy || !quote || quote.issues.length > 0 || !quote.sellers.length}
              onClick={() => void place()}
            >
              {t('placeOrder')}
            </Button>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
