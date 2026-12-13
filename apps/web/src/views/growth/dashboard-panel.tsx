'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ApiErrorAlert } from '@/components/api-error';
import { BarList, ChartCard, ColumnChart, StatTile } from '@/components/charts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useLocale } from '@/i18n/locale-provider';
import { fmt } from '@/lib/money';
import { useApi } from '@/lib/use-api';

interface Dashboard {
  sales: {
    revenue30: number;
    changePct: number | null;
    orders30: number;
    needAction: number;
    months: { month: string; revenue: number; orders: number }[];
    markets: { country: string; revenue: number; sharePct: number }[];
    topProducts: { name: string; quantity: number; orders: number }[];
  };
  b2b: { rfqs: number; rfqsNew: number };
  finance: {
    grossProfit30: number;
    grossMarginPct: number | null;
    estimatedCostLines: number;
    months: { month: string; grossProfit: number }[];
  } | null;
  marketing: { roas: number | null; spentMinor: number } | null;
  inventory: {
    lowStock: { id: string; name: { en: string; vi?: string }; available: number }[];
  } | null;
  crm: { open: number; overdue: number; forecast: number } | null;
}

/** Seller dashboard (spec 17). The API only returns the sections this role may see. */
export function DashboardPanel({ companyId }: { companyId: string }) {
  const t = useTranslations('mkt');
  const { locale } = useLocale();
  const res = useApi<Dashboard>(`/companies/${companyId}/dashboard`);
  const d = res.data;
  if (!d) return <ApiErrorAlert error={res.error} />;
  const usd = (m: number) => fmt(m, 'USD', locale);
  const country = (c: string) =>
    new Intl.DisplayNames([locale], { type: 'region', fallback: 'code' }).of(c) ?? c;
  const profitOf = new Map(d.finance?.months.map((m) => [m.month, m.grossProfit]));
  const monthLabel = (m: string) => `${m.slice(5)}/${m.slice(2, 4)}`;
  const change = d.sales.changePct;
  const none = d.sales.markets.length ? null : t('noSales');

  return (
    <div className="mt-4 space-y-4">
      <p className="text-xs text-muted-foreground">{t('simulated')}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label={t('revenue30')}
          value={usd(d.sales.revenue30)}
          note={
            change === null
              ? t('noPrev')
              : t('vsPrev', { pct: `${change > 0 ? '+' : ''}${change}` })
          }
          tone={change === null || change === 0 ? null : change > 0 ? 'good' : 'bad'}
        />
        <StatTile
          label={t('orders30')}
          value={String(d.sales.orders30)}
          note={t('needAction', { n: d.sales.needAction })}
        />
        {d.finance ? (
          <StatTile
            label={t('grossProfit')}
            value={usd(d.finance.grossProfit30)}
            note={[
              d.finance.grossMarginPct !== null
                ? t('margin', { pct: d.finance.grossMarginPct })
                : null,
              d.finance.estimatedCostLines
                ? t('estimated', { n: d.finance.estimatedCostLines })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ) : null}
        <StatTile
          label={t('rfqs')}
          value={String(d.b2b.rfqs)}
          note={t('rfqsNew', { n: d.b2b.rfqsNew })}
        />
        {d.crm ? (
          <StatTile
            label={t('crmOpen')}
            value={String(d.crm.open)}
            note={`${t('crmForecast', { v: usd(d.crm.forecast) })}${d.crm.overdue ? ` · ${t('crmOverdue', { n: d.crm.overdue })}` : ''}`}
          />
        ) : null}
        {d.marketing ? (
          <StatTile
            label={t('adRoas')}
            value={d.marketing.roas === null ? '—' : `${d.marketing.roas}×`}
            note={t('adSpend', { v: usd(d.marketing.spentMinor) })}
          />
        ) : null}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title={t('revenueByMonth')}
          tableLabel={t('showTable')}
          head={[t('month'), t('revenue'), t('orders'), ...(d.finance ? [t('profit')] : [])]}
          rows={d.sales.months.map((m) => [
            m.month,
            usd(m.revenue),
            m.orders,
            ...(d.finance ? [usd(profitOf.get(m.month) ?? 0)] : []),
          ])}
          empty={none}
        >
          <ColumnChart
            title={t('revenueByMonth')}
            data={d.sales.months.map((m) => ({
              key: m.month,
              label: monthLabel(m.month),
              value: m.revenue,
              text: usd(m.revenue),
              detail: [
                `${t('orders')}: ${m.orders}`,
                ...(d.finance ? [`${t('profit')}: ${usd(profitOf.get(m.month) ?? 0)}`] : []),
              ],
            }))}
          />
        </ChartCard>
        <ChartCard
          title={t('revenueByMarket')}
          tableLabel={t('showTable')}
          head={[t('country'), t('revenue'), t('share')]}
          rows={d.sales.markets.map((m) => [country(m.country), usd(m.revenue), `${m.sharePct}%`])}
          empty={none}
        >
          <BarList
            title={t('revenueByMarket')}
            data={d.sales.markets.map((m) => ({
              key: m.country,
              label: country(m.country),
              value: m.revenue,
              text: `${m.sharePct}%`,
              detail: [usd(m.revenue)],
            }))}
          />
        </ChartCard>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('topProducts')}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {d.sales.topProducts.length ? (
              <ol className="space-y-1">
                {d.sales.topProducts.map((p) => (
                  <li key={p.name} className="flex justify-between gap-3">
                    <span className="truncate">{p.name}</span>
                    <span className="whitespace-nowrap text-muted-foreground">
                      {p.quantity.toLocaleString(locale)} {t('units')}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-muted-foreground">{t('noSales')}</p>
            )}
          </CardContent>
        </Card>
        {d.inventory ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('lowStock')}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {d.inventory.lowStock.length ? (
                <ul className="space-y-1">
                  {d.inventory.lowStock.map((p) => (
                    <li key={p.id} className="flex justify-between gap-3">
                      <Link
                        className="truncate text-brand hover:underline"
                        href={`/seller/companies/${companyId}/products/${p.id}`}
                      >
                        {locale === 'vi' ? p.name.vi || p.name.en : p.name.en}
                      </Link>
                      <span>{t('left', { n: p.available })}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{t('noLowStock')}</p>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
