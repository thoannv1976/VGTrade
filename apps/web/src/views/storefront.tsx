'use client';

import { Factory, FileText, Globe2, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ApiErrorAlert } from '@/components/api-error';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/i18n/locale-provider';
import { fmt } from '@/lib/money';
import { ApiError } from '@/lib/api';
import { useApi } from '@/lib/use-api';
import type { Localized, Section, StoreDoc } from './store-builder';

interface StoreProduct {
  id: string;
  sku: string;
  name: Localized & { en: string };
  image: string | null;
  currency: string;
  minPriceMinor: number;
  maxPriceMinor: number;
  moq: number;
  unit: string;
  status: string;
}

interface StorefrontData {
  preview: boolean;
  products: StoreProduct[];
  store: StoreDoc;
  company: Record<string, unknown> & {
    name: string;
    targetMarkets: string[] | null;
    certifications: string[] | null;
  };
}

const TEMPLATE_CLASSES: Record<
  StoreDoc['template'],
  { page: string; card: string; heading: string }
> = {
  classic: {
    page: 'bg-slate-50',
    card: 'rounded-lg border bg-white p-6',
    heading: 'text-2xl font-bold',
  },
  modern: {
    page: 'bg-white',
    card: 'rounded-2xl bg-slate-50 p-8 shadow-sm',
    heading: 'text-3xl font-extrabold tracking-tight',
  },
  heritage: {
    page: 'bg-amber-50/60',
    card: 'rounded-none border-y border-amber-900/20 bg-amber-50 p-6',
    heading: 'font-serif text-2xl font-semibold',
  },
};

/** Public storefront (spec 12) – visible to signed-in users in the training environment. */
export function Storefront() {
  const { slug } = useParams<{ slug: string }>();
  const t = useTranslations('store');
  const tco = useTranslations('company');
  const ti = useTranslations('industries');
  const tp = useTranslations('products');
  const tm = useTranslations('markets');
  const { locale } = useLocale();
  const res = useApi<StorefrontData>(`/public/stores/${slug}`);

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
  const { store, company, preview } = res.data;
  const tpl = TEMPLATE_CLASSES[store.template] ?? TEMPLATE_CLASSES.classic;
  const loc = (v?: Localized) => (v?.[locale] || v?.en || v?.vi || '').trim();
  const str = (k: string) => (company[k] as string | null) ?? '';
  const primary = store.theme.primaryColor;
  const accent = store.theme.accentColor;
  const sections = store.sections.filter((s) => s.enabled);
  // a store document carries the id of its company
  const contact = new URLSearchParams({ companyId: store.id, company: company.name });

  const fallbackBody: Record<string, string> = {
    about: str('introduction'),
    capabilities: str('productionCapacity'),
    exportInfo: str('tradePolicies'),
  };

  function renderSection(s: Section) {
    const title = loc(s.title) || t(`sectionTypes.${s.type}` as 'sectionTypes.hero');
    const body = loc(s.body) || fallbackBody[s.type] || '';
    switch (s.type) {
      case 'hero':
        return null; // rendered as the page header
      case 'featuredProducts':
        return (
          <section key={s.type} className={tpl.card}>
            <h2 className={tpl.heading} style={{ color: primary }}>
              {title}
            </h2>
            {res.data!.products.length === 0 ? (
              <p className="mt-3 text-muted-foreground">{tp('empty')}</p>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {res.data!.products.map((prod) => (
                  <div key={prod.id} className="overflow-hidden rounded-lg border bg-white">
                    {prod.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset
                      <img src={prod.image} alt="" className="aspect-square w-full object-cover" />
                    ) : (
                      <div
                        className="grid aspect-square place-items-center text-4xl font-bold text-white"
                        style={{ backgroundColor: accent }}
                      >
                        {loc(prod.name).slice(0, 1)}
                      </div>
                    )}
                    <div className="space-y-1 p-3">
                      <p className="line-clamp-2 font-medium">{loc(prod.name)}</p>
                      <p className="font-semibold" style={{ color: primary }}>
                        {fmt(prod.minPriceMinor, prod.currency, locale)}
                        {prod.maxPriceMinor !== prod.minPriceMinor
                          ? ` – ${fmt(prod.maxPriceMinor, prod.currency, locale)}`
                          : ''}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {tp('minOrder', {
                          moq: prod.moq,
                          unit: tp(`units.${prod.unit}` as 'units.piece'),
                        })}
                      </p>
                      {prod.status === 'OUT_OF_STOCK' ? (
                        <Badge variant="destructive">{tp('outOfStock')}</Badge>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      case 'certifications':
        return (
          <section key={s.type} className={tpl.card}>
            <h2 className={tpl.heading} style={{ color: primary }}>
              {title}
            </h2>
            {body ? <p className="mt-3 whitespace-pre-line">{body}</p> : null}
            <ul className="mt-3 flex flex-wrap gap-2">
              {(company.certifications ?? []).map((c) => (
                <li key={c}>
                  <Badge variant="outline" className="gap-1">
                    <ShieldCheck className="size-3" aria-hidden /> {c}
                  </Badge>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">{t('certsNote')}</p>
          </section>
        );
      case 'exportInfo':
        return (
          <section key={s.type} className={tpl.card}>
            <h2 className={tpl.heading} style={{ color: primary }}>
              {title}
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Globe2 className="size-4" aria-hidden /> {t('markets')}:
              {(company.targetMarkets ?? []).map((m) => (
                <Badge key={m} style={{ backgroundColor: accent }}>
                  {tm.has(m) ? tm(m) : m}
                </Badge>
              ))}
            </div>
            {body ? <p className="mt-3 whitespace-pre-line">{body}</p> : null}
          </section>
        );
      case 'video':
        return s.videoUrl ? (
          <section key={s.type} className={tpl.card}>
            <h2 className={tpl.heading} style={{ color: primary }}>
              {title}
            </h2>
            <a
              href={s.videoUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="mt-3 inline-block underline"
            >
              {s.videoUrl}
            </a>
          </section>
        ) : null;
      case 'contact':
        return (
          <section key={s.type} className={tpl.card}>
            <h2 className={tpl.heading} style={{ color: primary }}>
              {title}
            </h2>
            {body ? <p className="mt-3 whitespace-pre-line">{body}</p> : null}
            <ul className="mt-3 space-y-1 text-sm">
              {str('address') ? (
                <li className="flex gap-2">
                  <MapPin className="size-4" aria-hidden />
                  {str('address')}
                </li>
              ) : null}
              {str('contactEmail') ? (
                <li className="flex gap-2">
                  <Mail className="size-4" aria-hidden />
                  {str('contactEmail')}
                </li>
              ) : null}
              {str('contactPhone') ? (
                <li className="flex gap-2">
                  <Phone className="size-4" aria-hidden />
                  {str('contactPhone')}
                </li>
              ) : null}
            </ul>
          </section>
        );
      case 'rfqCta':
        return (
          <section
            key={s.type}
            className="rounded-lg p-8 text-white"
            style={{ backgroundColor: primary }}
          >
            <h2 className="text-2xl font-bold">{title}</h2>
            <p className="mt-2 text-white/80">{body || t('rfqHelp')}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                nativeButton={false}
                style={{ backgroundColor: accent }}
                render={<Link href={`/buyer/rfqs/new?${contact}`} />}
              >
                <FileText className="size-4" /> {t('requestQuote')}
              </Button>
              <Button
                variant="outline"
                nativeButton={false}
                className="bg-transparent text-white"
                render={<Link href={`/buyer/messages/new?${contact}`} />}
              >
                <Mail className="size-4" /> {t('contactSupplier')}
              </Button>
            </div>
          </section>
        );
      default:
        return (
          <section key={s.type} className={tpl.card}>
            <h2 className={tpl.heading} style={{ color: primary }}>
              {title}
            </h2>
            {s.type === 'capabilities' ? (
              <Factory className="mt-3 size-6" style={{ color: accent }} aria-hidden />
            ) : null}
            {body ? <p className="mt-3 whitespace-pre-line leading-relaxed">{body}</p> : null}
            {s.type === 'about' && (str('vision') || str('mission')) ? (
              <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                {str('vision') ? (
                  <div>
                    <dt className="font-semibold">{tco('fields.vision')}</dt>
                    <dd className="text-sm">{str('vision')}</dd>
                  </div>
                ) : null}
                {str('mission') ? (
                  <div>
                    <dt className="font-semibold">{tco('fields.mission')}</dt>
                    <dd className="text-sm">{str('mission')}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
          </section>
        );
    }
  }

  const hero = sections.find((s) => s.type === 'hero');
  return (
    <div className={tpl.page}>
      {preview ? (
        <Alert className="rounded-none border-x-0">
          <AlertDescription>{t('preview')}</AlertDescription>
        </Alert>
      ) : null}
      <header
        className="relative text-white"
        style={{
          backgroundColor: primary,
          backgroundImage: store.bannerUrl
            ? `linear-gradient(rgba(0,0,0,.45), rgba(0,0,0,.45)), url(${JSON.stringify(store.bannerUrl)})`
            : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-6 px-4 py-14">
          {store.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- user-uploaded asset
            <img
              src={store.logoUrl}
              alt=""
              className="size-24 rounded-xl bg-white object-contain p-2"
            />
          ) : (
            <div
              className="grid size-24 place-items-center rounded-xl text-3xl font-bold"
              style={{ backgroundColor: accent }}
            >
              {company.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1
              className={
                store.template === 'heritage'
                  ? 'font-serif text-4xl font-semibold'
                  : 'text-4xl font-bold'
              }
            >
              {company.name}
            </h1>
            {str('nameVi') ? <p className="text-white/80">{str('nameVi')}</p> : null}
            <p className="mt-2 text-lg text-white/90">{loc(store.tagline) || str('slogan')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {str('industry') ? (
                <Badge variant="secondary">
                  {ti.has(str('industry')) ? ti(str('industry')) : str('industry')}
                </Badge>
              ) : null}
              <Badge style={{ backgroundColor: accent }}>{tco('simulated')}</Badge>
            </div>
          </div>
        </div>
        {hero && loc(hero.body) ? (
          <p className="mx-auto max-w-6xl px-4 pb-10 text-white/90">{loc(hero.body)}</p>
        ) : null}
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-10">{sections.map(renderSection)}</main>
    </div>
  );
}
