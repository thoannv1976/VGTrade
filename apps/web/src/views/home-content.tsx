'use client';

import Link from 'next/link';
import { useMessages, useTranslations } from 'next-intl';
import { ProductCard, type ProductCardData } from '@/components/market/product-card';
import { SearchBox } from '@/components/market/search-box';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';
import { useCurrency } from '@/lib/currency';
import { useApi } from '@/lib/use-api';

interface Home {
  categories: { id: string; name: { en: string; vi?: string } }[];
  featured: ProductCardData[];
  byMarket: Record<string, ProductCardData[]>;
  suppliers: {
    id: string;
    name: string;
    slug: string | null;
    logoUrl: string | null;
    productCount: number;
    industry: string | null;
  }[];
}

export function HomeContent() {
  const t = useTranslations('home');
  const tm = useTranslations('market');
  const nav = useTranslations('nav');
  const { user, me } = useAuth();
  const pillars = (useMessages() as { home: { pillars: string[] } }).home.pillars;
  const signedIn = Boolean(user && me?.status === 'ACTIVE');

  return (
    <>
      <section className="bg-gradient-to-br from-brand via-brand-light to-brand text-white">
        <div className="mx-auto max-w-7xl px-4 py-14">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold">
            {t('eyebrow')}
          </p>
          <h1 className="mt-3 max-w-3xl text-4xl font-bold leading-tight sm:text-5xl">
            {t('title')}
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-white/80">{t('subtitle')}</p>
          <div className="mt-8 max-w-2xl">
            {signedIn ? (
              <SearchBox />
            ) : (
              <div className="space-y-2">
                <Button
                  nativeButton={false}
                  render={<Link href="/login" />}
                  className="h-11 bg-vg-red px-6 hover:bg-vg-red/90"
                >
                  {tm('signInToBrowse')}
                </Button>
                <p className="text-sm text-white/70">{tm('signInHelp')}</p>
              </div>
            )}
          </div>
          <ul className="mt-6 flex flex-wrap gap-3">
            {pillars.map((p) => (
              <li key={p} className="rounded-full border border-white/25 px-4 py-1.5 text-sm">
                {p}
              </li>
            ))}
          </ul>
        </div>
      </section>
      {signedIn ? <MarketplaceSections /> : <Centers />}
      {signedIn ? null : <span className="sr-only">{nav('marketplace')}</span>}
    </>
  );
}

function MarketplaceSections() {
  const tm = useTranslations('market');
  const tmk = useTranslations('markets');
  const { locale } = useLocale();
  const { currency } = useCurrency();
  const home = useApi<Home>(`/public/home?currency=${currency}`);
  if (!home.data) {
    return (
      <div className="mx-auto grid max-w-7xl gap-4 px-4 py-10 sm:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="aspect-square" />
        ))}
      </div>
    );
  }
  const h = home.data;
  return (
    <div className="mx-auto max-w-7xl space-y-12 px-4 py-10">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold text-brand">{tm('allCategories')}</h2>
          <Link href="/categories" className="text-sm text-brand underline">
            {tm('viewAll')}
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {h.categories.map((c) => (
            <Link
              key={c.id}
              href={`/products?category=${c.id}`}
              className="rounded-lg border bg-white p-4 text-sm font-medium transition hover:border-brand hover:shadow-sm"
            >
              {locale === 'vi' ? c.name.vi || c.name.en : c.name.en}
            </Link>
          ))}
        </div>
      </section>
      <ProductRow title={tm('featured')} items={h.featured} href="/products?sort=newest" />
      {Object.entries(h.byMarket)
        .filter(([, items]) => items.length)
        .map(([m, items]) => (
          <ProductRow
            key={m}
            title={tm('byMarket', { market: tmk.has(m) ? tmk(m) : m })}
            items={items}
            href={`/products?market=${m}`}
          />
        ))}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold text-brand">{tm('topSuppliers')}</h2>
          <Link href="/suppliers" className="text-sm text-brand underline">
            {tm('viewAll')}
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {h.suppliers.map((s) => (
            <Link
              key={s.id}
              href={s.slug ? `/store/${s.slug}` : '/suppliers'}
              className="flex items-center gap-3 rounded-lg border bg-white p-4 hover:shadow-sm"
            >
              {s.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset
                <img src={s.logoUrl} alt="" className="size-12 rounded object-contain" />
              ) : (
                <div className="grid size-12 place-items-center rounded bg-brand font-bold text-white">
                  {s.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <p className="font-medium">{s.name}</p>
                <p className="text-xs text-muted-foreground">
                  {tm('productCount', { count: s.productCount })}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

function ProductRow({
  title,
  items,
  href,
}: {
  title: string;
  items: ProductCardData[];
  href: string;
}) {
  const tm = useTranslations('market');
  if (!items.length) return null;
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold text-brand">{title}</h2>
        <Link href={href} className="text-sm text-brand underline">
          {tm('viewAll')}
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {items.map((p) => (
          <ProductCard key={p.id} p={p} />
        ))}
      </div>
    </section>
  );
}

function Centers() {
  const t = useTranslations('home');
  const nav = useTranslations('nav');
  const centers = [
    { href: '/buyer', title: nav('buyer'), text: t('buyerText') },
    { href: '/seller', title: nav('seller'), text: t('sellerText') },
    { href: '/edu', title: nav('edu'), text: t('eduText') },
    { href: '/admin', title: nav('admin'), text: t('adminText') },
  ];
  return (
    <section className="mx-auto max-w-7xl px-4 py-14">
      <h2 className="text-2xl font-bold text-brand">{t('centersTitle')}</h2>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {centers.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <h3 className="font-semibold text-brand group-hover:text-vg-red">{c.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{c.text}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
