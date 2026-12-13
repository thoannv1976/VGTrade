'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { ApiErrorAlert } from '@/components/api-error';
import { StatTile } from '@/components/charts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';
import { fmt, fromInput } from '@/lib/money';
import { useApi } from '@/lib/use-api';

interface Voucher {
  id: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  percent: number | null;
  amountMinor: number | null;
  currency: string;
  minOrderMinor: number;
  usageLimit: number;
  usedCount: number;
  status: 'ACTIVE' | 'PAUSED';
  endsAt: string;
  issue: string | null;
}
interface Campaign {
  id: string;
  name: string;
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
  serving: boolean;
  bidMinor: number;
  budgetMinor: number;
  metrics: {
    impressions: number;
    clicks: number;
    spentMinor: number;
    conversions: number;
    attributedRevenueMinor: number;
    ctrPct: number | null;
    roas: number | null;
  };
}
interface Ads {
  budget: { allocatedMinor: number | null; availableMinor: number };
  totals: Campaign['metrics'];
  attributionDays: number;
  items: Campaign[];
}

const dateInput = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const iso = (v: FormDataEntryValue | null, end = false) =>
  new Date(`${String(v)}T${end ? '23:59:59' : '00:00:00'}+07:00`).toISOString();

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1 text-sm">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function MarketingPanel({
  companyId,
  canManage,
}: {
  companyId: string;
  canManage: boolean;
}) {
  return (
    <div className="mt-4 space-y-8">
      <Vouchers companyId={companyId} canManage={canManage} />
      <AdCampaigns companyId={companyId} canManage={canManage} />
    </div>
  );
}

function Vouchers({ companyId, canManage }: { companyId: string; canManage: boolean }) {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const { call } = useAuth();
  const list = useApi<Voucher[]>(`/companies/${companyId}/vouchers`);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<Voucher['type']>('PERCENT');
  const [error, setError] = useState<unknown>();
  const [dates] = useState(() => ({ from: dateInput(0), to: dateInput(30) }));

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const money = (k: string) => fromInput(String(f.get(k) ?? ''), 'USD') ?? undefined;
    setError(undefined);
    try {
      await call(`/companies/${companyId}/vouchers`, {
        method: 'POST',
        body: JSON.stringify({
          code: f.get('code'),
          type,
          percent: type === 'PERCENT' ? Number(f.get('percent')) : undefined,
          amountMinor: type === 'FIXED' ? money('amount') : undefined,
          currency: 'USD',
          minOrderMinor: money('minOrder') ?? 0,
          maxDiscountMinor: money('maxDiscount'),
          usageLimit: Number(f.get('usageLimit')),
          perBuyerLimit: Number(f.get('perBuyer')),
          startsAt: iso(f.get('start')),
          endsAt: iso(f.get('end'), true),
        }),
      });
      toast.success(t('created'));
      setOpen(false);
      void list.reload();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t('vouchers')}</h2>
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(!open)}>
            {open ? t('cancel') : t('newVoucher')}
          </Button>
        ) : null}
      </div>
      <ApiErrorAlert error={error ?? list.error} />
      {open ? (
        <Card>
          <CardContent className="pt-6">
            <form onSubmit={create} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label={t('code')}>
                <Input name="code" required pattern="[A-Za-z0-9]{4,20}" className="uppercase" />
              </Field>
              <Field label={t('type')}>
                <select
                  className="h-9 w-full rounded-md border bg-white px-2"
                  value={type}
                  onChange={(e) => setType(e.target.value as Voucher['type'])}
                >
                  <option value="PERCENT">{t('PERCENT')}</option>
                  <option value="FIXED">{t('FIXED')}</option>
                </select>
              </Field>
              {type === 'PERCENT' ? (
                <Field label={t('percent')}>
                  <Input name="percent" type="number" min={1} max={90} required />
                </Field>
              ) : (
                <Field label={`${t('amount')} (USD)`}>
                  <Input name="amount" inputMode="decimal" required />
                </Field>
              )}
              <Field label={`${t('minOrder')} (USD)`}>
                <Input name="minOrder" inputMode="decimal" />
              </Field>
              <Field label={`${t('maxDiscount')} (USD)`}>
                <Input name="maxDiscount" inputMode="decimal" />
              </Field>
              <Field label={t('usageLimit')}>
                <Input name="usageLimit" type="number" min={1} defaultValue={100} required />
              </Field>
              <Field label={t('perBuyer')}>
                <Input name="perBuyer" type="number" min={1} defaultValue={1} required />
              </Field>
              <Field label={t('start')}>
                <Input name="start" type="date" defaultValue={dates.from} required />
              </Field>
              <Field label={t('end')}>
                <Input name="end" type="date" defaultValue={dates.to} required />
              </Field>
              <div className="flex items-end">
                <Button type="submit">{t('create')}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
      {list.data && !list.data.length ? (
        <p className="text-sm text-muted-foreground">{t('noVouchers')}</p>
      ) : null}
      {list.data?.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('code')}</TableHead>
              <TableHead>{t('discount')}</TableHead>
              <TableHead>{t('minOrder')}</TableHead>
              <TableHead>{t('used')}</TableHead>
              <TableHead>{t('end')}</TableHead>
              <TableHead>{t('status')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-mono">{v.code}</TableCell>
                <TableCell>
                  {v.type === 'PERCENT' ? `${v.percent}%` : fmt(v.amountMinor, v.currency, locale)}
                </TableCell>
                <TableCell>
                  {v.minOrderMinor ? fmt(v.minOrderMinor, v.currency, locale) : '—'}
                </TableCell>
                <TableCell>
                  {v.usedCount}/{v.usageLimit}
                </TableCell>
                <TableCell>{new Date(v.endsAt).toLocaleDateString(locale)}</TableCell>
                <TableCell>
                  <Badge variant={v.issue ? 'secondary' : 'default'}>
                    {v.issue ? t(`voucherIssues.${v.issue}`) : t('live')}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  {canManage ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        setError(undefined);
                        try {
                          await call(`/vouchers/${v.id}/status`, {
                            method: 'PUT',
                            body: JSON.stringify({
                              status: v.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE',
                            }),
                          });
                          void list.reload();
                        } catch (err) {
                          setError(err);
                        }
                      }}
                    >
                      {v.status === 'ACTIVE' ? t('pause') : t('resume')}
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </section>
  );
}

function AdCampaigns({ companyId, canManage }: { companyId: string; canManage: boolean }) {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const { call } = useAuth();
  const ads = useApi<Ads>(`/companies/${companyId}/ad-campaigns`);
  const [open, setOpen] = useState(false);
  const products = useApi<
    { id: string; sku: string; name: { en: string; vi?: string }; status: string }[]
  >(open ? `/companies/${companyId}/products` : null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<unknown>();
  const [dates] = useState(() => ({ from: dateInput(0), to: dateInput(14) }));
  const usd = (m: number) => fmt(m, 'USD', locale);
  const list = (v: FormDataEntryValue | null) =>
    String(v ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  const live = (products.data ?? []).filter((p) =>
    ['PUBLISHED', 'OUT_OF_STOCK'].includes(p.status),
  );

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    try {
      await call(`/companies/${companyId}/ad-campaigns`, {
        method: 'POST',
        body: JSON.stringify({
          name: f.get('name'),
          productIds: picked,
          keywords: list(f.get('keywords')),
          markets: list(f.get('markets')).map((m) => m.toUpperCase()),
          bidMinor: fromInput(String(f.get('bid')), 'USD'),
          budgetMinor: fromInput(String(f.get('budget')), 'USD'),
          startsAt: iso(f.get('start')),
          endsAt: iso(f.get('end'), true),
        }),
      });
      toast.success(t('created'));
      setOpen(false);
      setPicked([]);
      void ads.reload();
    } catch (err) {
      setError(err);
    }
  }

  async function setStatus(id: string, status: Campaign['status']) {
    setError(undefined);
    try {
      await call(`/ad-campaigns/${id}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
      void ads.reload();
    } catch (err) {
      setError(err);
    }
  }

  const d = ads.data;
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t('ads')}</h2>
        {canManage && d?.budget.allocatedMinor !== null ? (
          <Button size="sm" onClick={() => setOpen(!open)}>
            {open ? t('cancel') : t('newCampaign')}
          </Button>
        ) : null}
      </div>
      <ApiErrorAlert error={error ?? ads.error} />
      {d ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label={t('budget')}
              value={d.budget.allocatedMinor === null ? '—' : usd(d.budget.availableMinor)}
              note={
                d.budget.allocatedMinor === null
                  ? t('noBudget')
                  : t('budgetLine', {
                      available: usd(d.budget.availableMinor),
                      allocated: usd(d.budget.allocatedMinor),
                    })
              }
            />
            <StatTile
              label={t('clicks')}
              value={d.totals.clicks.toLocaleString(locale)}
              note={`${t('impressions')}: ${d.totals.impressions.toLocaleString(locale)} · CTR ${d.totals.ctrPct ?? '—'}%`}
            />
            <StatTile
              label={t('attributed')}
              value={usd(d.totals.attributedRevenueMinor)}
              note={`${t('conversions')}: ${d.totals.conversions}`}
            />
            <StatTile
              label={t('roas')}
              value={d.totals.roas === null ? '—' : `${d.totals.roas}×`}
              note={`${t('spent')}: ${usd(d.totals.spentMinor)}`}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {t('attributionNote', { days: d.attributionDays })}
          </p>
        </>
      ) : null}
      {open ? (
        <Card>
          <CardContent className="pt-6">
            <form onSubmit={create} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label={t('name')}>
                <Input name="name" required minLength={2} />
              </Field>
              <Field label={t('bid')}>
                <Input name="bid" inputMode="decimal" defaultValue="0.50" required />
              </Field>
              <Field label={t('totalBudget')}>
                <Input name="budget" inputMode="decimal" defaultValue="50.00" required />
              </Field>
              <Field label={t('markets')}>
                <Input name="markets" placeholder="US, JP" />
              </Field>
              <div className="sm:col-span-2">
                <Field label={t('keywords')}>
                  <Input name="keywords" className="w-full" />
                </Field>
              </div>
              <Field label={t('start')}>
                <Input name="start" type="date" defaultValue={dates.from} required />
              </Field>
              <Field label={t('end')}>
                <Input name="end" type="date" defaultValue={dates.to} required />
              </Field>
              <fieldset className="text-sm sm:col-span-2 lg:col-span-4">
                <legend>{t('products')}</legend>
                <div className="mt-1 flex flex-wrap gap-3">
                  {live.map((p) => (
                    <label key={p.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={picked.includes(p.id)}
                        onChange={(e) =>
                          setPicked(
                            e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id),
                          )
                        }
                      />
                      {locale === 'vi' ? p.name.vi || p.name.en : p.name.en}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Button type="submit" disabled={!picked.length}>
                {t('create')}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
      {d && !d.items.length ? (
        <p className="text-sm text-muted-foreground">{t('noCampaigns')}</p>
      ) : null}
      {d?.items.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              {(
                [
                  'name',
                  'status',
                  'bid',
                  'impressions',
                  'clicks',
                  'ctr',
                  'spent',
                  'attributed',
                  'roas',
                ] as const
              ).map((h) => (
                <TableHead key={h}>{t(h)}</TableHead>
              ))}
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.items.map((c) => (
              <TableRow key={c.id}>
                <TableCell>{c.name}</TableCell>
                <TableCell>
                  <Badge variant={c.serving ? 'default' : 'secondary'}>
                    {c.serving
                      ? t('running')
                      : c.status === 'ACTIVE'
                        ? t('notRunning')
                        : t(c.status)}
                  </Badge>
                </TableCell>
                <TableCell>{usd(c.bidMinor)}</TableCell>
                <TableCell>{c.metrics.impressions.toLocaleString(locale)}</TableCell>
                <TableCell>{c.metrics.clicks}</TableCell>
                <TableCell>{c.metrics.ctrPct === null ? '—' : `${c.metrics.ctrPct}%`}</TableCell>
                <TableCell>
                  {usd(c.metrics.spentMinor)} / {usd(c.budgetMinor)}
                </TableCell>
                <TableCell>{usd(c.metrics.attributedRevenueMinor)}</TableCell>
                <TableCell>{c.metrics.roas === null ? '—' : `${c.metrics.roas}×`}</TableCell>
                <TableCell className="space-x-2 text-right whitespace-nowrap">
                  {canManage && c.status !== 'ENDED' ? (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void setStatus(c.id, c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')
                        }
                      >
                        {c.status === 'ACTIVE' ? t('pause') : t('resume')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void setStatus(c.id, 'ENDED')}
                      >
                        {t('endCampaign')}
                      </Button>
                    </>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </section>
  );
}
