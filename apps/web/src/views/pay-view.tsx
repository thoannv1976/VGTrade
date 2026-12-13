'use client';

import { CreditCard } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';
import { fmt } from '@/lib/money';
import { useApi } from '@/lib/use-api';

interface Payment {
  id: string;
  amountMinor: number;
  currency: string;
  status: string;
  method: string;
  providerPaymentId: string;
}

/** Training payment gateway. A real gateway would be an external page; here the buyer decides the outcome. */
export function PayView() {
  const { paymentId } = useParams<{ paymentId: string }>();
  const t = useTranslations('pay');
  const tc = useTranslations('checkout');
  const { locale } = useLocale();
  const { call } = useAuth();
  const payment = useApi<Payment>(`/payments/${paymentId}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function decide(outcome: 'SUCCESS' | 'FAILURE') {
    setBusy(true);
    setError(undefined);
    try {
      payment.setData(
        await call<Payment>(`/payments/${paymentId}/simulate`, {
          method: 'POST',
          body: JSON.stringify({ outcome }),
        }),
      );
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const p = payment.data;
  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <Card className="border-2 border-dashed border-gold">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="size-5" /> {t('title')}
          </CardTitle>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <ApiErrorAlert error={error ?? payment.error} />
          {p ? (
            <>
              <div className="flex items-end justify-between">
                <span className="text-sm text-muted-foreground">{t('amount')}</span>
                <span className="text-3xl font-bold text-brand">
                  {fmt(p.amountMinor, p.currency, locale)}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span>{tc(`methods.${p.method}` as 'methods.SIMULATED_CARD')}</span>
                <Badge
                  variant={
                    p.status === 'PAID'
                      ? 'default'
                      : p.status === 'PENDING'
                        ? 'secondary'
                        : 'destructive'
                  }
                >
                  {t(`statuses.${p.status}` as 'statuses.PAID')}
                </Badge>
              </div>
              <p className="font-mono text-xs text-muted-foreground">{p.providerPaymentId}</p>
              {p.status === 'PENDING' ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button disabled={busy} onClick={() => void decide('SUCCESS')}>
                    {t('approve')}
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => void decide('FAILURE')}>
                    {t('decline')}
                  </Button>
                </div>
              ) : (
                <Alert>
                  <AlertDescription>
                    {t(p.status === 'PAID' ? 'donePaid' : 'doneFailed')}
                  </AlertDescription>
                </Alert>
              )}
              <p className="text-xs text-muted-foreground">{t('notice')}</p>
              <Button
                variant="ghost"
                className="w-full"
                nativeButton={false}
                render={<Link href="/buyer" />}
              >
                {t('viewOrders')}
              </Button>
            </>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
