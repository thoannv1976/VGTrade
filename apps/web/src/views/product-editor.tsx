'use client';

import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { AiDescribeButton } from './ai/ai-panels';
import { toast } from 'sonner';
import { ApiErrorAlert, errorMessage } from '@/components/api-error';
import { PageShell } from '@/components/require-auth';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/lib/auth-context';
import { fromInput, toInput } from '@/lib/money';
import { useApi } from '@/lib/use-api';
import { useCategoryOptions } from '@/lib/use-categories';

const UNITS = [
  'piece',
  'box',
  'pack',
  'bag',
  'bottle',
  'kg',
  'tonne',
  'set',
  'carton',
  'pallet',
  'metre',
  'litre',
];
const CURRENCIES = [
  'USD',
  'EUR',
  'JPY',
  'KRW',
  'CNY',
  'GBP',
  'AUD',
  'SGD',
  'THB',
  'CAD',
  'AED',
  'VND',
];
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
const INCOTERMS = ['EXW', 'FCA', 'FAS', 'FOB', 'CPT', 'CIP', 'CFR', 'CIF', 'DAP', 'DPU', 'DDP'];
const EDITABLE = ['DRAFT', 'REJECTED'];
const selectCls = 'mt-1 h-9 w-full rounded-md border bg-white px-2 text-sm';

export interface Product {
  id: string;
  companyId: string;
  status: string;
  sku: string;
  name: { en: string; vi?: string };
  description: { en?: string; vi?: string };
  brand: string | null;
  categoryId: string;
  unit: string;
  currency: string;
  retailPriceMinor: number;
  wholesaleTiers: { minQty: number; unitPriceMinor: number }[];
  moq: number;
  samplePriceMinor: number | null;
  originRegion: string | null;
  hsCode: string | null;
  weightGrams: number | null;
  leadTimeDays: number | null;
  productionCapacity: string | null;
  certifications: string[];
  allowedMarkets: string[];
  incoterms: string[];
  videoUrl: string | null;
  variants: { sku: string; options: Record<string, string>; retailPriceMinor?: number }[];
  images: { url: string; path: string }[];
  preorder: boolean;
  lowStockThreshold: number;
  stockAvailable: number;
  reviewComment?: string | null;
  requiresLot?: boolean;
}

interface Detail {
  product: Product;
  cost?: { costPriceMinor: number } | null;
  permissions: string[];
}

/** Editable form state: prices as decimal strings. */
interface Form {
  sku: string;
  nameEn: string;
  nameVi: string;
  descEn: string;
  descVi: string;
  brand: string;
  categoryId: string;
  unit: string;
  currency: string;
  retail: string;
  sample: string;
  moq: string;
  tiers: { minQty: string; price: string }[];
  originRegion: string;
  hsCode: string;
  weight: string;
  leadTime: string;
  capacity: string;
  certifications: string;
  markets: string[];
  incoterms: string[];
  videoUrl: string;
  variants: { sku: string; options: string; price: string }[];
  preorder: boolean;
  lowStock: string;
}

function toForm(p?: Product): Form {
  const c = p?.currency ?? 'USD';
  return {
    sku: p?.sku ?? '',
    nameEn: p?.name.en ?? '',
    nameVi: p?.name.vi ?? '',
    descEn: p?.description.en ?? '',
    descVi: p?.description.vi ?? '',
    brand: p?.brand ?? '',
    categoryId: p?.categoryId ?? '',
    unit: p?.unit ?? 'piece',
    currency: c,
    retail: toInput(p?.retailPriceMinor, c),
    sample: toInput(p?.samplePriceMinor, c),
    moq: String(p?.moq ?? 1),
    tiers: (p?.wholesaleTiers ?? []).map((t) => ({
      minQty: String(t.minQty),
      price: toInput(t.unitPriceMinor, c),
    })),
    originRegion: p?.originRegion ?? '',
    hsCode: p?.hsCode ?? '',
    weight: p?.weightGrams?.toString() ?? '',
    leadTime: p?.leadTimeDays?.toString() ?? '',
    capacity: p?.productionCapacity ?? '',
    certifications: (p?.certifications ?? []).join('\n'),
    markets: p?.allowedMarkets ?? [],
    incoterms: p?.incoterms ?? [],
    videoUrl: p?.videoUrl ?? '',
    variants: (p?.variants ?? []).map((v) => ({
      sku: v.sku,
      options: Object.entries(v.options)
        .map(([k, val]) => `${k}=${val}`)
        .join('; '),
      price: toInput(v.retailPriceMinor, c),
    })),
    preorder: p?.preorder ?? false,
    lowStock: String(p?.lowStockThreshold ?? 10),
  };
}

const int = (v: string) => (v.trim() === '' ? undefined : Number(v));

function payload(f: Form) {
  const money = (v: string) => fromInput(v, f.currency);
  const content = {
    name: { en: f.nameEn, vi: f.nameVi || undefined },
    description: { en: f.descEn || undefined, vi: f.descVi || undefined },
    brand: f.brand || undefined,
    categoryId: f.categoryId,
    unit: f.unit,
    originRegion: f.originRegion || undefined,
    hsCode: f.hsCode || undefined,
    weightGrams: int(f.weight),
    productionCapacity: f.capacity || undefined,
    certifications: f.certifications
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean),
    allowedMarkets: f.markets,
    incoterms: f.incoterms,
    videoUrl: f.videoUrl || undefined,
    variants: f.variants
      .filter((v) => v.sku.trim())
      .map((v) => ({
        sku: v.sku,
        options: Object.fromEntries(
          v.options
            .split(';')
            .map((pair) => pair.split('=').map((x) => x.trim()))
            .filter((kv) => kv[0] && kv[1]) as [string, string][],
        ),
        retailPriceMinor: money(v.price) ?? undefined,
      })),
  };
  const price = {
    currency: f.currency,
    retailPriceMinor: money(f.retail) ?? 0,
    samplePriceMinor: money(f.sample),
    moq: Number(f.moq || 1),
    wholesaleTiers: f.tiers
      .filter((t) => t.minQty)
      .map((t) => ({ minQty: Number(t.minQty), unitPriceMinor: money(t.price) ?? 0 })),
  };
  const ops = {
    preorder: f.preorder,
    lowStockThreshold: Number(f.lowStock || 0),
    leadTimeDays: int(f.leadTime),
  };
  return { content, price, ops };
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function ProductEditor() {
  const { companyId, productId } = useParams<{ companyId: string; productId: string }>();
  const isNew = productId === 'new';
  const t = useTranslations('products');
  const tc = useTranslations('common');
  const tm = useTranslations('markets');
  const { call } = useAuth();
  const router = useRouter();
  const cats = useCategoryOptions();
  const detail = useApi<Detail>(isNew ? null : `/products/${productId}`);
  const [form, setForm] = useState<Form>(toForm());
  const [cost, setCost] = useState('');
  const [comment, setComment] = useState('');
  const [copySku, setCopySku] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!detail.data) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- local editable copy of the loaded product
    setForm(toForm(detail.data.product));
    setCost(toInput(detail.data.cost?.costPriceMinor, detail.data.product.currency));
  }, [detail.data]);

  const p = detail.data?.product;
  const perms = new Set(
    detail.data?.permissions ??
      (isNew ? ['products.update', 'pricing.manage', 'products.create'] : []),
  );
  const contentEditable =
    isNew || (perms.has('products.update') && EDITABLE.includes(p?.status ?? ''));
  const priceEditable = isNew || perms.has('pricing.manage');
  const opsEditable = isNew || perms.has('products.update');
  const reviewer = perms.has('products.approve') || perms.has('products.moderate');
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  async function run(fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      if (done) toast.success(done);
      await detail.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const { content, price, ops } = payload(form);
    if (isNew) {
      await run(async () => {
        const created = await call<Product>(`/companies/${companyId}/products`, {
          method: 'POST',
          body: JSON.stringify({ sku: form.sku, ...content, ...price, ...ops }),
        });
        router.replace(`/seller/companies/${companyId}/products/${created.id}`);
      }, tc('saved'));
      return;
    }
    const body = {
      ...(contentEditable ? content : {}),
      ...(priceEditable ? price : {}),
      ...(opsEditable ? ops : {}),
    };
    await run(
      () => call(`/products/${productId}`, { method: 'PATCH', body: JSON.stringify(body) }),
      tc('saved'),
    );
  }

  const action =
    (path: string, withComment = false) =>
    () =>
      run(async () => {
        await call(`/products/${productId}/${path}`, {
          method: 'POST',
          body: JSON.stringify(withComment ? { comment: comment || undefined } : {}),
        });
        setComment('');
      }, tc('saved'));

  if (!isNew && detail.error)
    return (
      <PageShell title={t('tab')}>
        <ApiErrorAlert error={detail.error} />
      </PageShell>
    );
  if (!isNew && !p) return <PageShell title={tc('loading')}>{null}</PageShell>;
  const status = p?.status ?? 'DRAFT';

  return (
    <PageShell
      title={isNew ? t('new') : `${p!.name.en} · ${p!.sku}`}
      actions={
        <div className="flex items-center gap-2">
          {!isNew ? (
            <Badge variant="secondary">{t(`statusNames.${status}` as 'statusNames.DRAFT')}</Badge>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link href={`/seller/companies/${companyId}?tab=products`} />}
          >
            {t('back')}
          </Button>
        </div>
      }
    >
      {!isNew && !contentEditable && perms.has('products.update') ? (
        <Alert className="mb-4">
          <AlertDescription>
            {t('locked', { status: t(`statusNames.${status}` as 'statusNames.DRAFT') })}
          </AlertDescription>
        </Alert>
      ) : null}
      {p?.reviewComment ? (
        <Alert
          className="mb-4"
          variant={status === 'REJECTED' || status === 'SUSPENDED' ? 'destructive' : 'default'}
        >
          <AlertDescription>
            <strong>{t('reviewComment')}:</strong> {p.reviewComment}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('sections.basic')}</CardTitle>
            </CardHeader>
            <CardContent>
              <fieldset disabled={!contentEditable || busy} className="grid gap-3 md:grid-cols-2">
                <label className="text-sm">
                  {t('sku')}
                  <Input
                    value={form.sku}
                    disabled={!isNew}
                    onChange={(e) => set({ sku: e.target.value.toUpperCase() })}
                    className="mt-1 font-mono"
                  />
                </label>
                <label className="text-sm">
                  {t('fields.brand')}
                  <Input
                    value={form.brand}
                    onChange={(e) => set({ brand: e.target.value })}
                    className="mt-1"
                  />
                </label>
                <label className="text-sm">
                  {t('fields.nameEn')}
                  <Input
                    value={form.nameEn}
                    onChange={(e) => set({ nameEn: e.target.value })}
                    className="mt-1"
                  />
                </label>
                <label className="text-sm">
                  {t('fields.nameVi')}
                  <Input
                    value={form.nameVi}
                    onChange={(e) => set({ nameVi: e.target.value })}
                    className="mt-1"
                  />
                </label>
                <label className="text-sm">
                  {t('category')}
                  <select
                    className={selectCls}
                    value={form.categoryId}
                    onChange={(e) => set({ categoryId: e.target.value })}
                  >
                    <option value="">—</option>
                    {cats.options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  {t('fields.unit')}
                  <select
                    className={selectCls}
                    value={form.unit}
                    onChange={(e) => set({ unit: e.target.value })}
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {t(`units.${u}` as 'units.piece')}
                      </option>
                    ))}
                  </select>
                </label>
                {!isNew && contentEditable ? (
                  <div className="md:col-span-2">
                    <AiDescribeButton
                      productId={productId}
                      onDraft={(d) => set({ descEn: d.en, descVi: d.vi })}
                    />
                  </div>
                ) : null}
                <label className="text-sm md:col-span-2">
                  {t('fields.descriptionEn')}
                  <Textarea
                    value={form.descEn}
                    onChange={(e) => set({ descEn: e.target.value })}
                    rows={4}
                    className="mt-1"
                  />
                </label>
                <label className="text-sm md:col-span-2">
                  {t('fields.descriptionVi')}
                  <Textarea
                    value={form.descVi}
                    onChange={(e) => set({ descVi: e.target.value })}
                    rows={3}
                    className="mt-1"
                  />
                </label>
              </fieldset>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('sections.pricing')}</CardTitle>
            </CardHeader>
            <CardContent>
              <fieldset disabled={!priceEditable || busy} className="space-y-3">
                <div className="grid gap-3 md:grid-cols-4">
                  <label className="text-sm">
                    {t('fields.currency')}
                    <select
                      className={selectCls}
                      value={form.currency}
                      onChange={(e) => set({ currency: e.target.value })}
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm">
                    {t('fields.retailPrice')}
                    <Input
                      inputMode="decimal"
                      value={form.retail}
                      onChange={(e) => set({ retail: e.target.value })}
                      className="mt-1"
                    />
                  </label>
                  <label className="text-sm">
                    {t('moq')}
                    <Input
                      type="number"
                      min={1}
                      value={form.moq}
                      onChange={(e) => set({ moq: e.target.value })}
                      className="mt-1"
                    />
                  </label>
                  <label className="text-sm">
                    {t('fields.samplePrice')}
                    <Input
                      inputMode="decimal"
                      value={form.sample}
                      onChange={(e) => set({ sample: e.target.value })}
                      className="mt-1"
                    />
                  </label>
                </div>
                <div>
                  <p className="text-sm font-medium">{t('fields.tiers')}</p>
                  {form.tiers.map((tier, i) => (
                    <div key={i} className="mt-2 flex items-center gap-2">
                      <Input
                        type="number"
                        min={1}
                        placeholder={t('fields.minQty')}
                        value={tier.minQty}
                        onChange={(e) =>
                          set({
                            tiers: form.tiers.map((x, j) =>
                              j === i ? { ...x, minQty: e.target.value } : x,
                            ),
                          })
                        }
                        className="w-40"
                      />
                      <Input
                        inputMode="decimal"
                        placeholder={t('fields.unitPrice')}
                        value={tier.price}
                        onChange={(e) =>
                          set({
                            tiers: form.tiers.map((x, j) =>
                              j === i ? { ...x, price: e.target.value } : x,
                            ),
                          })
                        }
                        className="w-40"
                      />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('remove')}
                        onClick={() => set({ tiers: form.tiers.filter((_, j) => j !== i) })}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  ))}
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    onClick={() => set({ tiers: [...form.tiers, { minQty: '', price: '' }] })}
                  >
                    {t('addTier')}
                  </Button>
                </div>
              </fieldset>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('sections.export')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <fieldset disabled={!contentEditable || busy} className="grid gap-3 md:grid-cols-3">
                <label className="text-sm">
                  {t('fields.originRegion')}
                  <Input
                    value={form.originRegion}
                    onChange={(e) => set({ originRegion: e.target.value })}
                    className="mt-1"
                  />
                </label>
                <label className="text-sm">
                  {t('fields.hsCode')}
                  <Input
                    value={form.hsCode}
                    onChange={(e) => set({ hsCode: e.target.value })}
                    className="mt-1"
                    placeholder="0901.21"
                  />
                </label>
                <label className="text-sm">
                  {t('fields.weight')}
                  <Input
                    type="number"
                    min={0}
                    value={form.weight}
                    onChange={(e) => set({ weight: e.target.value })}
                    className="mt-1"
                  />
                </label>
                <label className="text-sm md:col-span-3">
                  {t('fields.capacity')}
                  <Input
                    value={form.capacity}
                    onChange={(e) => set({ capacity: e.target.value })}
                    className="mt-1"
                  />
                </label>
                <fieldset className="text-sm md:col-span-3">
                  <legend>{t('fields.markets')}</legend>
                  <div className="mt-1 flex flex-wrap gap-3">
                    {MARKETS.map((m) => (
                      <label key={m} className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={form.markets.includes(m)}
                          onChange={(e) =>
                            set({
                              markets: e.target.checked
                                ? [...form.markets, m]
                                : form.markets.filter((x) => x !== m),
                            })
                          }
                        />
                        {tm(m)}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="text-sm md:col-span-3">
                  <legend>{t('fields.incoterms')}</legend>
                  <div className="mt-1 flex flex-wrap gap-3">
                    {INCOTERMS.map((m) => (
                      <label key={m} className="flex items-center gap-1 font-mono">
                        <input
                          type="checkbox"
                          checked={form.incoterms.includes(m)}
                          onChange={(e) =>
                            set({
                              incoterms: e.target.checked
                                ? [...form.incoterms, m]
                                : form.incoterms.filter((x) => x !== m),
                            })
                          }
                        />
                        {m}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="text-sm md:col-span-3">
                  {t('fields.certifications')}
                  <Textarea
                    value={form.certifications}
                    onChange={(e) => set({ certifications: e.target.value })}
                    rows={2}
                    className="mt-1"
                  />
                </label>
                <label className="text-sm md:col-span-3">
                  {t('fields.videoUrl')}
                  <Input
                    value={form.videoUrl}
                    onChange={(e) => set({ videoUrl: e.target.value })}
                    className="mt-1"
                  />
                </label>
              </fieldset>
              <fieldset disabled={!opsEditable || busy} className="grid gap-3 md:grid-cols-3">
                <label className="text-sm">
                  {t('fields.leadTime')}
                  <Input
                    type="number"
                    min={0}
                    value={form.leadTime}
                    onChange={(e) => set({ leadTime: e.target.value })}
                    className="mt-1"
                  />
                </label>
                <label className="text-sm">
                  {t('fields.lowStock')}
                  <Input
                    type="number"
                    min={0}
                    value={form.lowStock}
                    onChange={(e) => set({ lowStock: e.target.value })}
                    className="mt-1"
                  />
                </label>
                <label className="flex items-center gap-2 pt-6 text-sm">
                  <input
                    type="checkbox"
                    checked={form.preorder}
                    onChange={(e) => set({ preorder: e.target.checked })}
                  />
                  {t('fields.preorder')}
                </label>
              </fieldset>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('sections.variants')}</CardTitle>
            </CardHeader>
            <CardContent>
              <fieldset disabled={!contentEditable || busy}>
                {form.variants.map((v, i) => (
                  <div key={i} className="mb-2 flex flex-wrap items-center gap-2">
                    <Input
                      placeholder="SKU"
                      value={v.sku}
                      onChange={(e) =>
                        set({
                          variants: form.variants.map((x, j) =>
                            j === i ? { ...x, sku: e.target.value.toUpperCase() } : x,
                          ),
                        })
                      }
                      className="w-48 font-mono"
                    />
                    <Input
                      placeholder={t('fields.options')}
                      value={v.options}
                      onChange={(e) =>
                        set({
                          variants: form.variants.map((x, j) =>
                            j === i ? { ...x, options: e.target.value } : x,
                          ),
                        })
                      }
                      className="w-64"
                    />
                    <Input
                      placeholder={t('fields.retailPrice')}
                      inputMode="decimal"
                      value={v.price}
                      onChange={(e) =>
                        set({
                          variants: form.variants.map((x, j) =>
                            j === i ? { ...x, price: e.target.value } : x,
                          ),
                        })
                      }
                      className="w-32"
                    />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('remove')}
                      onClick={() => set({ variants: form.variants.filter((_, j) => j !== i) })}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    set({
                      variants: [...form.variants, { sku: `${form.sku}-`, options: '', price: '' }],
                    })
                  }
                >
                  {t('addVariant')}
                </Button>
              </fieldset>
            </CardContent>
          </Card>
          <ApiErrorAlert error={error} />
          {contentEditable || priceEditable || opsEditable ? (
            <Button onClick={() => void save()} disabled={busy}>
              {tc('save')}
            </Button>
          ) : null}
        </div>

        <div className="space-y-4">
          {!isNew && p ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t('sections.workflow')}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <p className="text-sm text-muted-foreground">
                    {t('stock')}: <strong>{p.stockAvailable}</strong>
                  </p>
                  {reviewer ? (
                    <Textarea
                      placeholder={t('reviewComment')}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      rows={2}
                      maxLength={2000}
                    />
                  ) : null}
                  {perms.has('products.submit') && EDITABLE.includes(status) ? (
                    <Button disabled={busy} onClick={action('submit')}>
                      {t('submit')}
                    </Button>
                  ) : null}
                  {reviewer && status === 'SUBMITTED' ? (
                    <Button variant="outline" disabled={busy} onClick={action('review')}>
                      {t('startReview')}
                    </Button>
                  ) : null}
                  {reviewer && ['SUBMITTED', 'UNDER_REVIEW'].includes(status) ? (
                    <>
                      <Button disabled={busy} onClick={action('approve', true)}>
                        {t('approve')}
                      </Button>
                      <Button variant="outline" disabled={busy} onClick={action('reject', true)}>
                        {t('reject')}
                      </Button>
                    </>
                  ) : null}
                  {perms.has('products.submit') && status === 'APPROVED' ? (
                    <Button disabled={busy} onClick={action('publish')}>
                      {t('publish')}
                    </Button>
                  ) : null}
                  {perms.has('products.submit') &&
                  ['PUBLISHED', 'OUT_OF_STOCK'].includes(status) ? (
                    <Button variant="outline" disabled={busy} onClick={action('unpublish')}>
                      {t('unpublish')}
                    </Button>
                  ) : null}
                  {perms.has('products.update') &&
                  ['APPROVED', 'PUBLISHED', 'OUT_OF_STOCK', 'SUSPENDED'].includes(status) ? (
                    <Button variant="outline" disabled={busy} onClick={action('revise')}>
                      {t('revise')}
                    </Button>
                  ) : null}
                  {reviewer && ['APPROVED', 'PUBLISHED', 'OUT_OF_STOCK'].includes(status) ? (
                    <Button variant="destructive" disabled={busy} onClick={action('suspend', true)}>
                      {t('suspend')}
                    </Button>
                  ) : null}
                  {reviewer && status === 'SUSPENDED' ? (
                    <Button disabled={busy} onClick={action('reinstate')}>
                      {t('reinstate')}
                    </Button>
                  ) : null}
                  {perms.has('products.create') ? (
                    <form
                      className="flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!copySku.trim()) return;
                        void run(async () => {
                          const copy = await call<Product>(`/products/${productId}/duplicate`, {
                            method: 'POST',
                            body: JSON.stringify({ sku: copySku.trim().toUpperCase() }),
                          });
                          router.push(`/seller/companies/${companyId}/products/${copy.id}`);
                        });
                      }}
                    >
                      <Input
                        placeholder={t('duplicateSku')}
                        value={copySku}
                        onChange={(e) => setCopySku(e.target.value.toUpperCase())}
                        className="font-mono"
                      />
                      <Button type="submit" variant="outline" disabled={busy || !copySku.trim()}>
                        {t('duplicate')}
                      </Button>
                    </form>
                  ) : null}
                  {perms.has('products.update') && status !== 'ARCHIVED' ? (
                    <Button
                      variant="ghost"
                      className="text-destructive"
                      disabled={busy}
                      onClick={action('archive')}
                    >
                      {t('archive')}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t('sections.images')}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    {p.images.map((img, i) => (
                      <div key={img.path} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset */}
                        <img
                          src={img.url}
                          alt=""
                          className="aspect-square w-full rounded border object-cover"
                        />
                        {contentEditable ? (
                          <button
                            type="button"
                            className="absolute right-1 top-1 rounded bg-white/90 p-1"
                            aria-label={t('remove')}
                            onClick={() =>
                              void run(() =>
                                call(`/products/${productId}/images/${i}`, { method: 'DELETE' }),
                              )
                            }
                          >
                            <Trash2 className="size-3" />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  {contentEditable ? (
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="text-xs"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        await run(async () =>
                          call(`/products/${productId}/images`, {
                            method: 'POST',
                            body: JSON.stringify({ contentBase64: await readBase64(file) }),
                          }),
                        );
                        e.target.value = '';
                      }}
                    />
                  ) : null}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t('sections.cost')}</CardTitle>
                </CardHeader>
                <CardContent>
                  {detail.data?.cost === undefined ? (
                    <p className="text-sm text-muted-foreground">{t('noCostAccess')}</p>
                  ) : (
                    <form
                      className="flex items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const minor = fromInput(cost, p.currency);
                        if (minor === null) return toast.error(tc('error'));
                        void run(
                          () =>
                            call(`/products/${productId}/cost`, {
                              method: 'PUT',
                              body: JSON.stringify({ costPriceMinor: minor }),
                            }),
                          tc('saved'),
                        );
                      }}
                    >
                      <label className="text-sm">
                        {t('fields.costPrice')} ({p.currency})
                        <Input
                          inputMode="decimal"
                          value={cost}
                          onChange={(e) => setCost(e.target.value)}
                          disabled={!perms.has('pricing.manage')}
                          className="mt-1"
                        />
                      </label>
                      {perms.has('pricing.manage') ? (
                        <Button type="submit" size="sm">
                          {tc('save')}
                        </Button>
                      ) : null}
                    </form>
                  )}
                </CardContent>
              </Card>
            </>
          ) : null}
          {error ? <p className="sr-only">{errorMessage(error, tc('error'))}</p> : null}
        </div>
      </div>
    </PageShell>
  );
}
