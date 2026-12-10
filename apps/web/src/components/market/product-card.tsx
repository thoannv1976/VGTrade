'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { useLocale } from '@/i18n/locale-provider';
import { fmt } from '@/lib/money';

export interface ProductCardData {
  id: string;
  sku: string;
  name: { en: string; vi?: string };
  image: string | null;
  currency: string;
  minPriceMinor: number;
  maxPriceMinor: number;
  display: { currency: string; minPriceMinor: number | null; maxPriceMinor: number | null };
  moq: number;
  unit: string;
  availability: 'IN_STOCK' | 'OUT_OF_STOCK' | 'PREORDER';
  certified: boolean;
  supplier: { id: string; name: string; slug: string | null } | null;
}

export function PriceRange({
  min,
  max,
  currency,
}: {
  min: number | null;
  max: number | null;
  currency: string;
}) {
  const { locale } = useLocale();
  if (min === null) return null;
  return (
    <>
      {fmt(min, currency, locale)}
      {max !== null && max !== min ? ` – ${fmt(max, currency, locale)}` : ''}
    </>
  );
}

export function ProductCard({ p }: { p: ProductCardData }) {
  const t = useTranslations('market');
  const tp = useTranslations('products');
  const { locale } = useLocale();
  const name = locale === 'vi' ? p.name.vi || p.name.en : p.name.en;
  const converted = p.display.currency !== p.currency;
  return (
    <Link
      href={`/products/${p.id}`}
      className="group flex flex-col overflow-hidden rounded-lg border bg-white transition hover:shadow-md"
    >
      {p.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset
        <img src={p.image} alt="" className="aspect-square w-full object-cover" />
      ) : (
        <div className="grid aspect-square place-items-center bg-gradient-to-br from-brand to-brand-light text-4xl font-bold text-white/90">
          {name.slice(0, 1)}
        </div>
      )}
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 text-sm font-medium group-hover:text-vg-red">{name}</p>
        <p className="font-semibold text-brand">
          {converted ? '≈ ' : ''}
          <PriceRange
            min={p.display.minPriceMinor}
            max={p.display.maxPriceMinor}
            currency={p.display.currency}
          />
        </p>
        <p className="text-xs text-muted-foreground">
          {t('moq', { moq: p.moq, unit: tp(`units.${p.unit}` as 'units.piece') })}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-1 pt-1">
          {p.availability !== 'IN_STOCK' ? (
            <Badge variant={p.availability === 'PREORDER' ? 'secondary' : 'destructive'}>
              {t(`availability.${p.availability}`)}
            </Badge>
          ) : null}
          {p.certified ? <Badge variant="outline">✓ cert.</Badge> : null}
          {p.supplier ? (
            <span className="truncate text-xs text-muted-foreground">{p.supplier.name}</span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
