'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useApi } from '@/lib/use-api';

interface Supplier {
  id: string;
  name: string;
  nameVi: string | null;
  slug: string | null;
  logoUrl: string | null;
  industry: string | null;
  targetMarkets: string[];
  verificationStatus: string;
  productCount: number;
}

const INDUSTRIES = [
  'agri-coffee-tea',
  'processed-food',
  'handicrafts',
  'wood-furniture',
  'textiles-fashion',
  'cosmetics',
  'ceramics',
  'industrial-electronics',
  'green-products',
  'other',
];

export function SuppliersView() {
  const t = useTranslations('market');
  const ti = useTranslations('industries');
  const tmk = useTranslations('markets');
  const tc = useTranslations('company');
  const [q, setQ] = useState('');
  const [industry, setIndustry] = useState('');
  const res = useApi<{ total: number; items: Supplier[] }>(
    `/public/suppliers?limit=60${industry ? `&industry=${industry}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
  );

  return (
    <PageShell title={t('suppliers')}>
      <div className="mb-6 flex flex-wrap gap-3">
        <Input
          placeholder={t('supplier')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
        <select
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          className="h-9 rounded-md border bg-white px-2 text-sm"
          aria-label={t('industry')}
        >
          <option value="">
            {t('industry')}: {t('any')}
          </option>
          {INDUSTRIES.map((i) => (
            <option key={i} value={i}>
              {ti(i)}
            </option>
          ))}
        </select>
      </div>
      <ApiErrorAlert error={res.error} />
      {res.data && res.data.items.length === 0 ? (
        <p className="text-muted-foreground">{t('noSuppliers')}</p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(res.data?.items ?? []).map((s) => (
          <Link
            key={s.id}
            href={s.slug ? `/store/${s.slug}` : '#'}
            className="rounded-lg border bg-white p-5 transition hover:shadow-md"
          >
            <div className="flex items-center gap-3">
              {s.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset
                <img src={s.logoUrl} alt="" className="size-14 rounded object-contain" />
              ) : (
                <div className="grid size-14 place-items-center rounded bg-brand text-lg font-bold text-white">
                  {s.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <p className="font-semibold text-brand">{s.name}</p>
                {s.nameVi ? <p className="text-xs text-muted-foreground">{s.nameVi}</p> : null}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1 text-xs">
              {s.industry ? (
                <Badge variant="secondary">
                  {ti.has(s.industry) ? ti(s.industry) : s.industry}
                </Badge>
              ) : null}
              {s.targetMarkets.map((m) => (
                <Badge key={m} variant="outline">
                  {tmk.has(m) ? tmk(m) : m}
                </Badge>
              ))}
            </div>
            <p className="mt-3 text-sm">{t('productCount', { count: s.productCount })}</p>
            {s.verificationStatus === 'SIMULATED' ? (
              <p className="mt-1 text-xs text-muted-foreground">{tc('simulated')}</p>
            ) : null}
          </Link>
        ))}
      </div>
    </PageShell>
  );
}
