'use client';

import { FileText, Mail, Package, ShoppingCart, Store } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { errorMessage } from '@/components/api-error';
import { notifyCartChanged } from '@/components/market/cart-link';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth-context';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ReportProduct } from './growth/platform-panels';
import { ApiErrorAlert } from '@/components/api-error';
import { ProductCard, type ProductCardData } from '@/components/market/product-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useLocale } from '@/i18n/locale-provider';
import { ApiError } from '@/lib/api';
import { useCurrency } from '@/lib/currency';
import { fmt } from '@/lib/money';
import { useApi } from '@/lib/use-api';

interface Detail {
  product: {
    id: string;
    sku: string;
    name: { en: string; vi?: string };
    description: { en?: string; vi?: string };
    brand: string | null;
    unit: string;
    currency: string;
    retailPriceMinor: number;
    wholesaleTiers: { minQty: number; unitPriceMinor: number }[];
    moq: number;
    samplePriceMinor: number | null;
    countryOfOrigin: string;
    originRegion: string | null;
    hsCode: string | null;
    weightGrams: number | null;
    leadTimeDays: number | null;
    productionCapacity: string | null;
    certifications: string[];
    allowedMarkets: string[];
    incoterms: string[];
    videoUrl: string | null;
    variants: { sku: string; options: Record<string, string>; retailPriceMinor: number | null }[];
    images: string[];
    availability: 'IN_STOCK' | 'OUT_OF_STOCK' | 'PREORDER';
    restricted: boolean;
    simulated: boolean;
  };
  category: { id: string; name: { en: string; vi?: string } } | null;
  supplier: {
    id: string;
    name: string;
    slug: string | null;
    logoUrl: string | null;
    industry: string | null;
    verificationStatus: string;
  } | null;
  display: {
    currency: string;
    retailPriceMinor: number | null;
    samplePriceMinor: number | null;
    tiers: { minQty: number; unitPriceMinor: number | null }[];
  };
  fx: { simulated: boolean; source: string };
}

/** Product detail (spec 15). Purchase / RFQ actions arrive in phases 5–6. */
export function ProductDetail() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('market');
  const tp = useTranslations('products');
  const tmk = useTranslations('markets');
  const { locale } = useLocale();
  const { currency } = useCurrency();
  const res = useApi<Detail>(`/public/products/${id}?currency=${currency}`);
  const similar = useApi<ProductCardData[]>(`/public/products/${id}/similar?currency=${currency}`);
  const [image, setImage] = useState(0);

  if (res.error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        {res.error instanceof ApiError && res.error.status === 404 ? (
          <p className="text-muted-foreground">{t('notFound')}</p>
        ) : (
          <ApiErrorAlert error={res.error} />
        )}
      </div>
    );
  }
  if (!res.data) return null;
  const { product: p, supplier, display, category } = res.data;
  const loc = (v: { en?: string; vi?: string }) =>
    (locale === 'vi' ? v.vi || v.en : v.en || v.vi) ?? '';
  const money = (minor: number | null) =>
    minor === null ? '' : fmt(minor, display.currency, locale);
  const native = (minor: number) => fmt(minor, p.currency, locale);
  const converted = display.currency !== p.currency;
  const unit = tp(`units.${p.unit}` as 'units.piece');
  const tierRows = [
    { minQty: 1, display: display.retailPriceMinor, native: p.retailPriceMinor },
    ...display.tiers.map((d, i) => ({
      minQty: d.minQty,
      display: d.unitPriceMinor,
      native: p.wholesaleTiers[i]!.unitPriceMinor,
    })),
  ];

  const specs: [string, string | null][] = [
    [
      t('origin'),
      `${p.originRegion ? `${p.originRegion}, ` : ''}${tmk.has(p.countryOfOrigin) ? tmk(p.countryOfOrigin) : p.countryOfOrigin}`,
    ],
    [t('hsCode'), p.hsCode],
    [t('weight'), p.weightGrams ? `${p.weightGrams} g` : null],
    [t('leadTime'), p.leadTimeDays ? t('days', { n: p.leadTimeDays }) : null],
    [t('capacity'), p.productionCapacity],
    [t('incoterms'), p.incoterms.join(', ') || null],
    ['SKU', p.sku],
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <nav className="mb-4 text-sm text-muted-foreground">
        <Link href="/products" className="underline">
          {t('products')}
        </Link>
        {category ? (
          <>
            {' / '}
            <Link href={`/products?category=${category.id}`} className="underline">
              {loc(category.name)}
            </Link>
          </>
        ) : null}
      </nav>
      <div className="grid gap-8 lg:grid-cols-2">
        <div>
          {p.images.length ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset */}
              <img
                src={p.images[image]}
                alt={loc(p.name)}
                className="aspect-square w-full rounded-lg border object-cover"
              />
              <div className="mt-2 flex gap-2">
                {p.images.map((src, i) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setImage(i)}
                    className={`size-16 overflow-hidden rounded border-2 ${i === image ? 'border-brand' : 'border-transparent'}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset */}
                    <img src={src} alt="" className="size-full object-cover" />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="grid aspect-square place-items-center rounded-lg bg-gradient-to-br from-brand to-brand-light text-7xl font-bold text-white/80">
              <Package className="size-24" aria-hidden />
            </div>
          )}
        </div>
        <div className="space-y-5">
          <div>
            <h1 className="text-3xl font-bold text-brand">{loc(p.name)}</h1>
            {p.brand ? <p className="text-sm text-muted-foreground">{p.brand}</p> : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Badge
                variant={
                  p.availability === 'IN_STOCK'
                    ? 'default'
                    : p.availability === 'PREORDER'
                      ? 'secondary'
                      : 'destructive'
                }
              >
                {t(`availability.${p.availability}`)}
              </Badge>
              {p.simulated ? <Badge variant="outline">{t('simulatedProduct')}</Badge> : null}
            </div>
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('priceTiers')}</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('quantity')}</TableHead>
                    <TableHead>{t('unitPrice')}</TableHead>
                    {converted ? <TableHead>{p.currency}</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tierRows.map((r, i) => (
                    <TableRow
                      key={r.minQty}
                      className={
                        r.minQty <= p.moq && (tierRows[i + 1]?.minQty ?? Infinity) > p.moq
                          ? 'bg-amber-50'
                          : ''
                      }
                    >
                      <TableCell>
                        {i === 0
                          ? t('retail')
                          : `≥ ${r.minQty.toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-US')} ${unit}`}
                      </TableCell>
                      <TableCell className="font-semibold">
                        {converted ? '≈ ' : ''}
                        {money(r.display)}
                      </TableCell>
                      {converted ? (
                        <TableCell className="text-xs text-muted-foreground">
                          {native(r.native)}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="mt-2 text-sm">
                {t('moq', { moq: p.moq, unit })}
                {p.samplePriceMinor !== null
                  ? ` · ${t('sample')}: ${money(display.samplePriceMinor)}`
                  : ''}
              </p>
              {converted ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('approx', {
                    source: res.data.fx.simulated ? t('simulatedRates') : res.data.fx.source,
                  })}
                </p>
              ) : null}
            </CardContent>
          </Card>
          {p.variants.length ? (
            <div>
              <p className="mb-1 text-sm font-medium">{t('variants')}</p>
              <div className="flex flex-wrap gap-2">
                {p.variants.map((v) => (
                  <Badge key={v.sku} variant="outline">
                    {Object.values(v.options).join(' · ')}
                    {v.retailPriceMinor !== null ? ` · ${native(v.retailPriceMinor)}` : ''}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
          <BuyBox productId={p.id} baseSku={p.sku} variants={p.variants} unit={unit} />
          {supplier ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                nativeButton={false}
                render={
                  <Link
                    href={`/buyer/rfqs/new?${new URLSearchParams({ companyId: supplier.id, company: supplier.name, productId: p.id, name: loc(p.name), categoryId: category?.id ?? '' })}`}
                  />
                }
              >
                <FileText className="size-4" /> {t('requestQuote')}
              </Button>
              <Button
                variant="outline"
                nativeButton={false}
                render={
                  <Link
                    href={`/buyer/messages/new?${new URLSearchParams({ companyId: supplier.id, company: supplier.name, productId: p.id })}`}
                  />
                }
              >
                <Mail className="size-4" /> {t('contactSupplier')}
              </Button>
            </div>
          ) : null}
          {supplier ? (
            <Card>
              <CardContent className="flex items-center gap-3 pt-6">
                {supplier.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset
                  <img src={supplier.logoUrl} alt="" className="size-12 rounded object-contain" />
                ) : (
                  <div className="grid size-12 place-items-center rounded bg-brand font-bold text-white">
                    {supplier.name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="flex-1">
                  <p className="text-xs text-muted-foreground">{t('supplierCard')}</p>
                  <p className="font-semibold">{supplier.name}</p>
                </div>
                {supplier.slug ? (
                  <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<Link href={`/store/${supplier.slug}`} />}
                  >
                    <Store className="size-4" /> {t('visitStore')}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
      <div className="mt-10 grid gap-8 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <h2 className="mb-2 text-xl font-bold text-brand">{t('description')}</h2>
          <p className="whitespace-pre-line leading-relaxed">{loc(p.description)}</p>
          {p.videoUrl ? (
            <a
              href={p.videoUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="mt-3 inline-block text-sm underline"
            >
              {p.videoUrl}
            </a>
          ) : null}
        </section>
        <section className="space-y-4">
          <div>
            <h2 className="mb-2 text-xl font-bold text-brand">{t('specs')}</h2>
            <dl className="divide-y rounded-lg border bg-white text-sm">
              {specs
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 px-3 py-2">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-right font-medium">{v}</dd>
                  </div>
                ))}
            </dl>
          </div>
          <div>
            <p className="text-sm font-medium">{t('markets')}</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {p.allowedMarkets.map((m) => (
                <Badge key={m} variant="secondary">
                  {tmk.has(m) ? tmk(m) : m}
                </Badge>
              ))}
            </div>
          </div>
          {p.certifications.length ? (
            <div>
              <p className="text-sm font-medium">{t('certifications')}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {p.certifications.map((c) => (
                  <Badge key={c} variant="outline">
                    {c}
                  </Badge>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{t('declared')}</p>
            </div>
          ) : null}
        </section>
      </div>
      <div className="mt-6">
        <ReportProduct key={p.id} productId={p.id} />
      </div>
      {(similar.data ?? []).length ? (
        <section className="mt-12">
          <h2 className="mb-3 text-xl font-bold text-brand">{t('similar')}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {similar.data!.map((s) => (
              <ProductCard key={s.id} p={s} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function BuyBox({
  productId,
  baseSku,
  variants,
  unit,
}: {
  productId: string;
  baseSku: string;
  variants: { sku: string; options: Record<string, string> }[];
  unit: string;
}) {
  const t = useTranslations('market');
  const tc = useTranslations('cart');
  const { call } = useAuth();
  const router = useRouter();
  const [qty, setQty] = useState(1);
  const [sku, setSku] = useState(baseSku);
  const [busy, setBusy] = useState(false);

  async function add(goToCart: boolean) {
    setBusy(true);
    try {
      await call('/cart/items', {
        method: 'POST',
        body: JSON.stringify({ productId, sku, quantity: qty }),
      });
      notifyCartChanged();
      toast.success(tc('added'));
      if (goToCart) router.push('/cart');
    } catch (err) {
      toast.error(errorMessage(err, 'Error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border bg-white p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {variants.length ? (
          <select
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className="h-9 rounded-md border bg-white px-2"
            aria-label={t('variants')}
          >
            <option value={baseSku}>{baseSku}</option>
            {variants.map((v) => (
              <option key={v.sku} value={v.sku}>
                {Object.values(v.options).join(' · ')}
              </option>
            ))}
          </select>
        ) : null}
        <Input
          type="number"
          min={1}
          value={qty}
          onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
          className="w-24"
          aria-label={t('quantity')}
        />
        <span className="text-muted-foreground">{unit}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button disabled={busy} onClick={() => void add(false)}>
          <ShoppingCart className="size-4" /> {t('addToCart')}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void add(true)}>
          {t('buyNow')}
        </Button>
      </div>
    </div>
  );
}
