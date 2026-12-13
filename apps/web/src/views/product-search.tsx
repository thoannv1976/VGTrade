'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ApiErrorAlert } from '@/components/api-error';
import { ProductCard, type ProductCardData } from '@/components/market/product-card';
import { SponsoredRow } from '@/components/market/sponsored-row';
import { SearchBox } from '@/components/market/search-box';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-context';
import { useCurrency } from '@/lib/currency';
import { useCategoryOptions } from '@/lib/use-categories';

interface Result {
  total: number;
  nextOffset: number | null;
  items: ProductCardData[];
  facets: {
    categories: { key: string; count: number }[];
    markets: { key: string; count: number }[];
  };
  didYouMean: string | null;
  fx: { simulated: boolean; source: string };
}

type FilterKey =
  | 'q'
  | 'category'
  | 'market'
  | 'minPrice'
  | 'maxPrice'
  | 'moqMax'
  | 'certified'
  | 'inStock'
  | 'supplier'
  | 'sort';
const MARKETS = [
  'US',
  'EU',
  'DE',
  'FR',
  'IT',
  'JP',
  'KR',
  'CN',
  'GB',
  'AU',
  'SG',
  'TH',
  'PH',
  'CA',
  'AE',
  'VN',
];
const selectCls = 'mt-1 h-9 w-full rounded-md border bg-white px-2 text-sm';

/** Search results with filters kept in the URL (shareable, back-button friendly). */
export function ProductSearch() {
  const t = useTranslations('market');
  const tmk = useTranslations('markets');
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { call, me } = useAuth();
  const { currency } = useCurrency();
  const cats = useCategoryOptions();
  const [result, setResult] = useState<Result | null>(null);
  const [items, setItems] = useState<ProductCardData[]>([]);
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(false);
  const qs = params.toString();
  const adQuery = new URLSearchParams(
    ['q', 'category', 'market'].flatMap((k) => {
      const v = params.get(k);
      return v ? [[k, v]] : [];
    }),
  );
  adQuery.set('currency', currency);

  const query = (offset: number) => {
    const sp = new URLSearchParams(qs);
    sp.set('currency', currency);
    sp.set('offset', String(offset));
    sp.set('limit', '24');
    return `/public/products?${sp.toString()}`;
  };

  useEffect(() => {
    if (me?.status !== 'ACTIVE') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    setLoading(true);
    call<Result>(query(0))
      .then((r) => {
        setResult(r);
        setItems(r.items);
        setError(undefined);
      })
      .catch(setError)
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- query derives from qs + currency
  }, [qs, currency, me?.status, call]);

  const update = (patch: Record<string, string | null>) => {
    const sp = new URLSearchParams(qs);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') sp.delete(k);
      else sp.set(k, v);
    }
    router.replace(`${pathname}?${sp.toString()}`);
  };
  const get = (k: FilterKey) => params.get(k) ?? '';
  const catLabel = (id: string) => cats.options.find((o) => o.id === id)?.category;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <div className="rounded-lg bg-brand p-4">
        <SearchBox key={get('q')} initial={get('q')} onSearch={(q) => update({ q })} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-4">
        <aside className="space-y-4 text-sm">
          <h2 className="font-semibold">{t('filters')}</h2>
          <label className="block">
            {t('category')}
            <select
              className={selectCls}
              value={get('category')}
              onChange={(e) => update({ category: e.target.value })}
            >
              <option value="">{t('any')}</option>
              {cats.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            {t('market')}
            <select
              className={selectCls}
              value={get('market')}
              onChange={(e) => update({ market: e.target.value })}
            >
              <option value="">{t('any')}</option>
              {MARKETS.map((m) => (
                <option key={m} value={m}>
                  {tmk(m)}
                </option>
              ))}
            </select>
          </label>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              update({
                minPrice: String(f.get('minPrice') ?? ''),
                maxPrice: String(f.get('maxPrice') ?? ''),
                moqMax: String(f.get('moqMax') ?? ''),
                supplier: String(f.get('supplier') ?? ''),
              });
            }}
          >
            <p>{t('price', { currency })}</p>
            <div className="flex gap-2">
              <Input
                name="minPrice"
                inputMode="decimal"
                placeholder={t('min')}
                defaultValue={get('minPrice')}
                key={`min-${get('minPrice')}`}
              />
              <Input
                name="maxPrice"
                inputMode="decimal"
                placeholder={t('max')}
                defaultValue={get('maxPrice')}
                key={`max-${get('maxPrice')}`}
              />
            </div>
            <label className="block">
              {t('moqMax')}
              <Input
                name="moqMax"
                type="number"
                min={1}
                defaultValue={get('moqMax')}
                key={`moq-${get('moqMax')}`}
                className="mt-1"
              />
            </label>
            <label className="block">
              {t('supplier')}
              <Input
                name="supplier"
                defaultValue={get('supplier')}
                key={`sup-${get('supplier')}`}
                className="mt-1"
              />
            </label>
            <Button type="submit" size="sm">
              {t('apply')}
            </Button>
          </form>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={get('certified') === 'true'}
              onChange={(e) => update({ certified: e.target.checked ? 'true' : null })}
            />
            {t('certified')}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={get('inStock') === 'true'}
              onChange={(e) => update({ inStock: e.target.checked ? 'true' : null })}
            />
            {t('inStock')}
          </label>
          <Button variant="ghost" size="sm" onClick={() => router.replace(pathname)}>
            {t('clear')}
          </Button>
        </aside>
        <section className="lg:col-span-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {result ? t('results', { total: result.total }) : null}
              {get('category') && catLabel(get('category'))
                ? ` · ${catLabel(get('category'))!.name.en}`
                : ''}
            </p>
            <label className="flex items-center gap-2 text-sm">
              {t('sort')}
              <select
                className="h-9 rounded-md border bg-white px-2"
                value={get('sort') || 'relevance'}
                onChange={(e) =>
                  update({ sort: e.target.value === 'relevance' ? null : e.target.value })
                }
              >
                {(['relevance', 'price_asc', 'price_desc', 'newest'] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`sorts.${s}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {result?.didYouMean ? (
            <p className="mb-3 text-sm">
              {t('didYouMean')}{' '}
              <button
                type="button"
                className="font-semibold text-brand underline"
                onClick={() => update({ q: result.didYouMean })}
              >
                {result.didYouMean}
              </button>
              ?
            </p>
          ) : null}
          <SponsoredRow key={adQuery.toString()} query={adQuery.toString()} />
          <ApiErrorAlert error={error} />
          {loading && !items.length ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="aspect-square" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((p) => (
                <ProductCard key={p.id} p={p} />
              ))}
            </div>
          )}
          {result?.nextOffset !== null && result?.nextOffset !== undefined ? (
            <div className="mt-6 text-center">
              <Button
                variant="outline"
                disabled={loading}
                onClick={async () => {
                  setLoading(true);
                  try {
                    const r = await call<Result>(query(result.nextOffset!));
                    setResult(r);
                    setItems((prev) => [...prev, ...r.items]);
                  } catch (err) {
                    setError(err);
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                {t('loadMore')}
              </Button>
            </div>
          ) : null}
          {result && currency !== 'USD' ? (
            <p className="mt-6 text-xs text-muted-foreground">
              {t('approx', {
                source: result.fx.simulated ? t('simulatedRates') : result.fx.source,
              })}
            </p>
          ) : null}
          <p className="sr-only">
            <Link href="/categories">{t('allCategories')}</Link>
          </p>
        </section>
      </div>
    </div>
  );
}
