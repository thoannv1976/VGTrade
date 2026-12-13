'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useLocale } from '@/i18n/locale-provider';
import { localTime } from '@/lib/dates';
import { useAuth } from '@/lib/auth-context';
import { useCurrency } from '@/lib/currency';
import { fmt, fromInput } from '@/lib/money';
import { useApi } from '@/lib/use-api';
import {
  type QuotationDetail,
  QuotationStatus,
  type Rfq,
  RfqFacts,
  RfqStatus,
  VersionCard,
  useUnitName,
} from './common';

interface Compared {
  id: string;
  number: string;
  companyId: string;
  companyName: string;
  status: string;
  version: number;
  currency: string;
  totalMinor: number;
  incoterm: string;
  namedPlace: string;
  paymentTerms: string;
  leadTimeDays: number;
  validUntil: string;
  expired: boolean;
  sample: { available: boolean };
  compare: { currency: string; totalMinor: number | null; avgUnitPriceMinor: number | null };
}

export function BuyerRfqList() {
  const unitName = useUnitName();
  const t = useTranslations('b2b');
  const format = useFormatter();
  const rfqs = useApi<Rfq[]>('/me/rfqs');
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" nativeButton={false} render={<Link href="/buyer/rfqs/new" />}>
          {t('newRfq')}
        </Button>
      </div>
      <ApiErrorAlert error={rfqs.error} />
      {rfqs.data && !rfqs.data.length && (
        <p className="text-sm text-muted-foreground">{t('noRfqs')}</p>
      )}
      {!!rfqs.data?.length && (
        <div className="rounded-md border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('number')}</TableHead>
                <TableHead>{t('productName')}</TableHead>
                <TableHead>{t('quantity')}</TableHead>
                <TableHead>{t('destination')}</TableHead>
                <TableHead>{t('created')}</TableHead>
                <TableHead>{t('status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rfqs.data.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/buyer/rfqs/${r.id}`} className="font-mono text-brand underline">
                      {r.number}
                    </Link>
                  </TableCell>
                  <TableCell>{r.productName}</TableCell>
                  <TableCell>
                    {r.quantity} {unitName(r.unit)}
                  </TableCell>
                  <TableCell>{r.destinationCountry}</TableCell>
                  <TableCell className="text-xs">
                    {r.createdAt
                      ? format.dateTime(new Date(r.createdAt), { dateStyle: 'short' })
                      : ''}
                  </TableCell>
                  <TableCell>
                    <RfqStatus status={r.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

export function BuyerRfqDetail() {
  const t = useTranslations('b2b');
  const { id } = useParams<{ id: string }>();
  const { currency } = useCurrency();
  const { locale } = useLocale();
  const { call } = useAuth();
  const rfq = useApi<{ rfq: Rfq; isBuyer: boolean }>(`/rfqs/${id}`);
  const quotes = useApi<Compared[]>(`/rfqs/${id}/quotations?currency=${currency}`);
  const [open, setOpen] = useState<string | null>(null);
  const r = rfq.data?.rfq;

  return (
    <PageShell
      title={r ? `${r.number} – ${r.productName}` : t('rfqs')}
      actions={
        r?.status === 'OPEN' && (
          <Button
            variant="outline"
            onClick={async () => {
              await call(`/rfqs/${id}/close`, { method: 'POST' });
              toast.success(t('closed'));
              void rfq.reload();
            }}
          >
            {t('close')}
          </Button>
        )
      }
    >
      <ApiErrorAlert error={rfq.error ?? quotes.error} />
      {r && (
        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <RfqStatus status={r.status} />{' '}
                {r.visibility === 'INVITED' && (
                  <Badge variant="outline">{t('reasons.INVITED')}</Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <RfqFacts rfq={r} />
            </CardContent>
          </Card>
          <div className="min-w-0 space-y-3">
            <h2 className="font-semibold">
              {t('quotes')}{' '}
              <span className="text-xs font-normal text-muted-foreground">
                ({t('compareIn', { currency })})
              </span>
            </h2>
            {quotes.data && !quotes.data.length && (
              <p className="text-sm text-muted-foreground">{t('noQuotes')}</p>
            )}
            {!!quotes.data?.length && (
              <div className="rounded-md border bg-white">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('from')}</TableHead>
                      <TableHead>{t('total')}</TableHead>
                      <TableHead>{t('unitAvg')}</TableHead>
                      <TableHead>{t('incoterm')}</TableHead>
                      <TableHead>{t('leadTime')}</TableHead>
                      <TableHead>{t('validUntil')}</TableHead>
                      <TableHead>{t('status')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {quotes.data.map((q) => (
                      <TableRow
                        key={q.id}
                        className="cursor-pointer"
                        onClick={() => setOpen(open === q.id ? null : q.id)}
                        data-state={open === q.id ? 'selected' : undefined}
                      >
                        <TableCell className="font-medium text-brand underline">
                          {q.companyName}
                        </TableCell>
                        <TableCell>
                          {fmt(q.compare.totalMinor, currency, locale)}
                          {q.currency !== currency && (
                            <span className="block text-xs text-muted-foreground">
                              {fmt(q.totalMinor, q.currency, locale)}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>{fmt(q.compare.avgUnitPriceMinor, currency, locale)}</TableCell>
                        <TableCell>
                          {q.incoterm} {q.namedPlace}
                        </TableCell>
                        <TableCell>{t('leadTimeDays', { days: q.leadTimeDays })}</TableCell>
                        <TableCell className={q.expired ? 'text-destructive' : ''}>
                          {q.expired ? t('expired') : q.validUntil}
                        </TableCell>
                        <TableCell>
                          <QuotationStatus status={q.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            {open && (
              <BuyerQuotationPanel
                key={open}
                quotationId={open}
                onChange={() => {
                  void quotes.reload();
                  void rfq.reload();
                }}
              />
            )}
          </div>
        </div>
      )}
    </PageShell>
  );
}

function BuyerQuotationPanel({
  quotationId,
  onChange,
}: {
  quotationId: string;
  onChange: () => void;
}) {
  const t = useTranslations('b2b');
  const router = useRouter();
  const { call } = useAuth();
  const { locale } = useLocale();
  const d = useApi<QuotationDetail>(`/quotations/${quotationId}`);
  const [msg, setMsg] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<unknown>();
  const [confirming, setConfirming] = useState(false);
  const q = d.data?.quotation;
  const v = q?.latest;
  const open = q && ['SENT', 'NEGOTIATING'].includes(q.status);

  async function act<T>(path: string, body: unknown, done: (r: T) => void) {
    setError(undefined);
    try {
      const r = await call<T>(path, { method: 'POST', body: JSON.stringify(body) });
      done(r);
      onChange();
      void d.reload();
    } catch (err) {
      setError(err);
    }
  }

  if (!q || !v) return <ApiErrorAlert error={d.error} />;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {q.companyName} · <span className="font-mono text-sm">{q.number}</span>{' '}
          <QuotationStatus status={q.status} />
          <Button
            size="sm"
            variant="ghost"
            nativeButton={false}
            render={<Link href={`/buyer/messages/new?companyId=${q.companyId}&rfqId=${q.rfqId}`} />}
          >
            {t('contactSupplier')}
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ApiErrorAlert error={error} />
        <VersionCard quotationId={q.id} number={q.number} v={v} />
        {open && (
          <div className="flex flex-wrap gap-2">
            {confirming ? (
              <div className="flex w-full flex-wrap items-center gap-2 rounded-md border border-brand/40 bg-brand/5 p-2 text-sm">
                <span className="flex-1">{t('acceptConfirm')}</span>
                <Button
                  onClick={() =>
                    void act<{ order: { id: string; number: string } }>(
                      `/quotations/${q.id}/accept`,
                      { version: v.version },
                      (r) => {
                        toast.success(t('accepted', { number: r.order.number }));
                        router.push(`/buyer/orders/${r.order.id}`);
                      },
                    )
                  }
                >
                  {t('accept', { v: v.version })}
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  {t('cancel')}
                </Button>
              </div>
            ) : (
              <Button disabled={d.data?.expired} onClick={() => setConfirming(true)}>
                {t('accept', { v: v.version })}
              </Button>
            )}
            {v.sample.available && v.sample.priceMinor !== undefined && (
              <Button
                variant="outline"
                onClick={() =>
                  void act<{ order: { id: string; number: string } }>(
                    `/quotations/${q.id}/sample-order`,
                    {},
                    (r) => {
                      toast.success(t('sampleOrdered', { number: r.order.number }));
                      router.push(`/buyer/orders/${r.order.id}`);
                    },
                  )
                }
              >
                {t('orderSample')}
              </Button>
            )}
          </div>
        )}
        {(q.negotiation.length > 0 || open) && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t('negotiation')}</h3>
            {q.negotiation.map((n, i) => (
              <p key={i} className="rounded bg-slate-50 p-2 text-xs">
                <b>{n.by === 'BUYER' ? t('you') : q.companyName}</b> · {localTime(n.at)} –{' '}
                {n.message}
                {n.targetUnitPriceMinor !== undefined &&
                  ` (${t('targetUnitPrice')}: ${fmt(n.targetUnitPriceMinor, v.currency, locale)})`}
              </p>
            ))}
            {open && (
              <form
                className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]"
                onSubmit={(e) => {
                  e.preventDefault();
                  const target = fromInput(price, v.currency);
                  void act(
                    `/quotations/${q.id}/counter`,
                    { message: msg, targetUnitPriceMinor: target ?? undefined },
                    () => {
                      toast.success(t('counterSent'));
                      setMsg('');
                      setPrice('');
                    },
                  );
                }}
              >
                <Textarea
                  aria-label={t('counterMessage')}
                  placeholder={t('counterMessage')}
                  required
                  minLength={3}
                  value={msg}
                  onChange={(e) => setMsg(e.target.value)}
                  rows={2}
                />
                <Input
                  aria-label={t('targetUnitPrice')}
                  placeholder={`${t('targetUnitPrice')} (${v.currency})`}
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
                <Button type="submit" variant="outline">
                  {t('sendCounter')}
                </Button>
              </form>
            )}
          </div>
        )}
        {d.data!.versions.length > 1 && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              {t('versions')} ({d.data!.versions.length})
            </summary>
            <div className="mt-2 space-y-2">
              {d
                .data!.versions.slice(0, -1)
                .reverse()
                .map((x) => (
                  <VersionCard key={x.version} quotationId={q.id} number={q.number} v={x} />
                ))}
            </div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
