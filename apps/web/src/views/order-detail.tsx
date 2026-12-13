'use client';

import { Star } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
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
import { useAuth } from '@/lib/auth-context';
import { fmt, fromInput } from '@/lib/money';
import { useApi } from '@/lib/use-api';
import { AiOrderPayButton } from './ai/ai-panels';
import { PdfButton } from './b2b/common';

export interface Order {
  id: string;
  number: string;
  groupId: string;
  companyId: string;
  companyName: string;
  buyerName: string | null;
  createdAt: string;
  status: string;
  paymentStatus: string;
  shippingStatus: string;
  paymentCurrency: string;
  subtotalMinor: number;
  shippingMinor: number;
  totalMinor: number;
  refundedMinor: number;
  type?: 'B2C' | 'B2B' | 'B2B_SAMPLE';
  rfqId?: string;
  quotationVersion?: number;
  proformaInvoiceId?: string;
  paymentId?: string;
  aiGenerated?: boolean;
  discountMinor?: number;
  voucher?: { code: string } | null;
  incoterm?: string;
  namedPlace?: string;
  paymentTerms?: string;
  items: {
    productId: string | null;
    sku: string;
    name: { en: string; vi?: string };
    quantity: number;
    quoteCurrency: string;
    unitPriceMinor: number;
    lineTotalMinor: number;
    variant: Record<string, string> | null;
  }[];
  settlement: { currency: string; totalMinor: number; platformFeeMinor: number };
  fx: { rates: Record<string, number>; capturedAt: string; source: string };
  shippingAddress: {
    fullName: string;
    line1: string;
    city: string;
    postalCode: string;
    country: string;
  };
  carrier: string;
  trackingNumber?: string;
  timeline: { at: string; event: string }[];
}
interface Detail {
  order: Order;
  shipment: {
    carrier: string;
    trackingNumber: string;
    status: string;
    estimatedDelivery: string;
    events: { at: string; status: string; location: string }[];
  } | null;
  isBuyer: boolean;
  permissions: string[];
}

export function StatusBadges({
  o,
}: {
  o: Pick<Order, 'status' | 'paymentStatus' | 'shippingStatus'>;
}) {
  const t = useTranslations('orders');
  const v = (s: string) =>
    ['COMPLETED', 'PAID', 'DELIVERED'].includes(s)
      ? 'default'
      : ['CANCELLED', 'FAILED', 'RETURNED', 'REFUNDED'].includes(s)
        ? 'destructive'
        : 'secondary';
  return (
    <span className="inline-flex flex-wrap gap-1">
      <Badge variant={v(o.status)}>{t(`statuses.${o.status}` as 'statuses.PENDING')}</Badge>
      <Badge variant={v(o.paymentStatus)}>
        {t(`paymentStatuses.${o.paymentStatus}` as 'paymentStatuses.PAID')}
      </Badge>
      <Badge variant={v(o.shippingStatus)}>
        {t(`shippingStatuses.${o.shippingStatus}` as 'shippingStatuses.NOT_READY')}
      </Badge>
    </span>
  );
}

const CARRIERS = ['DHL', 'FEDEX', 'UPS', 'EMS', 'VNPOST'];

function B2bOrderInfo({ o, isBuyer }: { o: Order; isBuyer: boolean }) {
  const t = useTranslations('b2b');
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-md border bg-white p-3 text-sm">
      <Badge variant="secondary">
        {o.type === 'B2B_SAMPLE' ? t('sampleOrder') : t('b2bOrder')}
      </Badge>
      {o.incoterm && (
        <span>
          {t('incoterm')}: <b>{o.incoterm}</b> {o.namedPlace} (Incoterms® 2020)
        </span>
      )}
      {o.paymentTerms && o.type === 'B2B' && (
        <span>
          {t('paymentTerms')}: {t(`paymentTermsList.${o.paymentTerms}`)}
        </span>
      )}
      {o.rfqId && (
        <Link
          href={
            isBuyer ? `/buyer/rfqs/${o.rfqId}` : `/seller/rfqs/${o.rfqId}?company=${o.companyId}`
          }
          className="text-brand underline"
        >
          {t('fromQuotation')} v{o.quotationVersion}
        </Link>
      )}
      {o.proformaInvoiceId && (
        <span className="ml-auto flex items-center gap-2">
          {t('proformaInvoice')}
          <PdfButton
            path={`/documents/${o.proformaInvoiceId}/pdf`}
            filename={`proforma-${o.number}.pdf`}
          />
        </span>
      )}
    </div>
  );
}

export function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('orders');
  const tc = useTranslations('cart');
  const tb = useTranslations('b2b');
  const tai = useTranslations('ai');
  const tm = useTranslations('mkt');
  const format = useFormatter();
  const { locale } = useLocale();
  const { call } = useAuth();
  const res = useApi<Detail>(`/orders/${id}`);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [carrier, setCarrier] = useState('DHL');

  if (res.error)
    return (
      <PageShell title={t('number')}>
        <ApiErrorAlert error={res.error} />
      </PageShell>
    );
  if (!res.data) return null;
  const { order: o, shipment, isBuyer, permissions } = res.data;
  const can = (x: string) => permissions.includes(x);
  const money = (m: number, c = o.paymentCurrency) => fmt(m, c, locale);
  const name = (n: { en: string; vi?: string }) => (locale === 'vi' ? n.vi || n.en : n.en);
  const date = (s: string) =>
    format.dateTime(new Date(s), { dateStyle: 'medium', timeStyle: 'short' });

  async function run(path: string, body: object = {}, headers?: Record<string, string>) {
    setBusy(true);
    setError(undefined);
    try {
      await call(`/orders/${id}/${path}`, { method: 'POST', body: JSON.stringify(body), headers });
      toast.success('OK');
      await res.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const buyerCanCancel = isBuyer && o.status === 'CONFIRMED';
  const sellerCanCancel =
    can('orders.manage') &&
    ['CONFIRMED', 'PROCESSING'].includes(o.status) &&
    ['NOT_READY', 'PREPARING'].includes(o.shippingStatus);

  return (
    <PageShell
      title={`${t('number')} ${o.number}`}
      actions={
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={
            <Link href={isBuyer ? '/buyer' : `/seller/companies/${o.companyId}?tab=orders`} />
          }
        >
          {t('back')}
        </Button>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <StatusBadges o={o} />
        <span className="text-muted-foreground">
          {o.companyName} · {o.buyerName} · {date(o.createdAt)}
        </span>
      </div>
      {o.type && o.type !== 'B2C' && <B2bOrderInfo o={o} isBuyer={isBuyer} />}
      {o.aiGenerated && (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm">
          {tai('aiOrder')}
        </p>
      )}
      <ApiErrorAlert error={error} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('items')}</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>SKU</TableHead>
                    <TableHead />
                    <TableHead className="text-right">{tc('quantity')}</TableHead>
                    <TableHead className="text-right">{t('total')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {o.items.map((i, k) => (
                    <TableRow key={`${i.sku}-${k}`}>
                      <TableCell className="font-mono text-xs">{i.sku}</TableCell>
                      <TableCell>
                        {i.productId ? (
                          <Link href={`/products/${i.productId}`} className="hover:underline">
                            {name(i.name)}
                          </Link>
                        ) : (
                          name(i.name)
                        )}
                      </TableCell>
                      <TableCell className="text-right">{i.quantity}</TableCell>
                      <TableCell className="text-right">
                        {money(i.lineTotalMinor, i.quoteCurrency)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <dl className="mt-3 space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt>{tc('subtotal')}</dt>
                  <dd>{money(o.subtotalMinor)}</dd>
                </div>
                {o.discountMinor ? (
                  <div className="flex justify-between">
                    <dt>
                      {tm('discount')} ({o.voucher?.code})
                    </dt>
                    <dd>−{money(o.discountMinor)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between">
                  <dt>
                    {o.type && o.type !== 'B2C' ? tb('extras') : `${t('shipping')} (${o.carrier})`}
                  </dt>
                  <dd>{money(o.shippingMinor)}</dd>
                </div>
                <div className="flex justify-between text-base font-semibold">
                  <dt>{t('total')}</dt>
                  <dd>{money(o.totalMinor)}</dd>
                </div>
                {o.refundedMinor ? (
                  <div className="flex justify-between text-destructive">
                    <dt>{t('refunded')}</dt>
                    <dd>−{money(o.refundedMinor)}</dd>
                  </div>
                ) : null}
                {!isBuyer ? (
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <dt>
                      {t('settlement')} · {t('platformFee')}
                    </dt>
                    <dd>
                      {money(o.settlement.totalMinor, o.settlement.currency)} · −
                      {money(o.settlement.platformFeeMinor, o.settlement.currency)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex justify-between text-xs text-muted-foreground">
                  <dt>{t('fxRate')}</dt>
                  <dd>
                    1 USD = {(o.fx.rates[o.paymentCurrency] ?? 1_000_000) / 1_000_000}{' '}
                    {o.paymentCurrency} · {date(o.fx.capturedAt)}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
          {shipment ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('tracking')}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  {t('carrier')}: {shipment.carrier} · {t('trackingNumber')}:{' '}
                  <span className="font-mono">{shipment.trackingNumber}</span> · {t('eta')}:{' '}
                  {shipment.estimatedDelivery}
                </p>
              </CardHeader>
              <CardContent>
                <ol className="space-y-2 border-l pl-4 text-sm">
                  {shipment.events.map((e, i) => (
                    <li key={i}>
                      <span className="font-medium">
                        {t(`shippingStatuses.${e.status}` as 'shippingStatuses.IN_TRANSIT')}
                      </span>
                      {' – '}
                      {e.location}
                      <span className="block text-xs text-muted-foreground">{date(e.at)}</span>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          ) : null}
          {isBuyer && o.shippingStatus === 'DELIVERED' ? <ReviewForm order={o} /> : null}
        </div>
        <div className="space-y-4">
          <Card>
            <CardContent className="flex flex-col gap-2 pt-6">
              {isBuyer && o.status === 'PENDING' && o.paymentStatus === 'UNPAID' && o.paymentId ? (
                <Button
                  nativeButton={false}
                  render={<Link href={`/checkout/pay/${o.paymentId}`} />}
                >
                  {t('payNow')}
                </Button>
              ) : null}
              {o.aiGenerated &&
              o.paymentStatus === 'UNPAID' &&
              o.status === 'PENDING' &&
              can('simulation.manage') ? (
                <AiOrderPayButton orderId={o.id} onDone={() => void res.reload()} />
              ) : null}
              {can('orders.manage') && o.status === 'CONFIRMED' ? (
                <Button disabled={busy} onClick={() => void run('process')}>
                  {t('process')}
                </Button>
              ) : null}
              {can('logistics.manage') &&
              o.status === 'PROCESSING' &&
              o.shippingStatus === 'PREPARING' ? (
                <div className="flex gap-2">
                  <select
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                    className="h-9 rounded-md border bg-white px-2 text-sm"
                    aria-label={t('carrier')}
                  >
                    {CARRIERS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <Button disabled={busy} onClick={() => void run('ship', { carrier })}>
                    {t('ship')}
                  </Button>
                </div>
              ) : null}
              {(can('logistics.manage') || can('simulation.manage')) &&
              shipment &&
              shipment.status !== 'DELIVERED' ? (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run('shipment/advance')}
                >
                  {t('advance')}
                </Button>
              ) : null}
              {buyerCanCancel || sellerCanCancel ? (
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void run('cancel', {})}
                >
                  {t('cancel')}
                </Button>
              ) : null}
              {isBuyer && o.status === 'COMPLETED' ? (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run('return-request', {
                      reason: String(new FormData(e.currentTarget).get('reason')),
                    });
                  }}
                >
                  <Textarea
                    name="reason"
                    placeholder={t('returnReason')}
                    required
                    minLength={5}
                    rows={2}
                  />
                  <Button type="submit" variant="outline" disabled={busy}>
                    {t('returnRequest')}
                  </Button>
                </form>
              ) : null}
              {can('payments.refund') && o.paymentStatus === 'PAID' ? (
                <form
                  className="space-y-2 rounded-md border p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const minor = fromInput(String(f.get('amount')), o.paymentCurrency);
                    if (!minor) return;
                    void run(
                      'refunds',
                      { amountMinor: minor, reason: String(f.get('reason')) },
                      { 'Idempotency-Key': `ui-rf-${Date.now()}` },
                    );
                  }}
                >
                  <p className="text-sm font-medium">{t('refund')}</p>
                  <Input
                    name="amount"
                    inputMode="decimal"
                    placeholder={t('refundAmount', { currency: o.paymentCurrency })}
                    required
                  />
                  <Input name="reason" placeholder={t('refundReason')} required minLength={3} />
                  <Button type="submit" size="sm" disabled={busy}>
                    {t('refund')}
                  </Button>
                </form>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('address')}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {o.shippingAddress.fullName}
              <br />
              {o.shippingAddress.line1}
              <br />
              {o.shippingAddress.city} {o.shippingAddress.postalCode}, {o.shippingAddress.country}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('timeline')}</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-1 text-xs">
                {o.timeline.map((e, i) => (
                  <li key={i}>
                    <span className="font-medium">{t(`events.${e.event}` as 'events.PAID')}</span> ·{' '}
                    {date(e.at)}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}

function ReviewForm({ order }: { order: Order }) {
  const t = useTranslations('orders');
  const { locale } = useLocale();
  const { call } = useAuth();
  const [rating, setRating] = useState(5);
  const [error, setError] = useState<unknown>();
  const [done, setDone] = useState<string[]>([]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('review')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {order.items
          .filter(
            (i): i is typeof i & { productId: string } =>
              !!i.productId && !done.includes(i.productId),
          )
          .map((i) => (
            <form
              key={i.productId}
              className="space-y-2 rounded-md border p-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(undefined);
                try {
                  await call(`/orders/${order.id}/reviews`, {
                    method: 'POST',
                    body: JSON.stringify({
                      productId: i.productId,
                      rating,
                      comment: String(new FormData(e.currentTarget).get('comment')) || undefined,
                    }),
                  });
                  setDone([...done, i.productId]);
                  toast.success(t('reviewed'));
                } catch (err) {
                  setError(err);
                }
              }}
            >
              <p className="text-sm font-medium">
                {locale === 'vi' ? i.name.vi || i.name.en : i.name.en}
              </p>
              <div className="flex gap-1" role="radiogroup" aria-label={t('rating')}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n}`}>
                    <Star
                      className={`size-5 ${n <= rating ? 'fill-gold text-gold' : 'text-slate-300'}`}
                    />
                  </button>
                ))}
              </div>
              <Textarea name="comment" placeholder={t('comment')} rows={2} maxLength={2000} />
              <Button type="submit" size="sm">
                {t('submitReview')}
              </Button>
            </form>
          ))}
        <ApiErrorAlert error={error} />
      </CardContent>
    </Card>
  );
}
