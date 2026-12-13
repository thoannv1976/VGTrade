'use client';

import { useTranslations } from 'next-intl';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';
import { ProductCard, type ProductCardData } from './product-card';

/** Sponsored products, kept apart from the organic results and always labelled. */
export function SponsoredRow({ query }: { query: string }) {
  const t = useTranslations('mkt');
  const { call } = useAuth();
  const ads = useApi<{ items: { token: string; product: ProductCardData }[] }>(
    `/public/sponsored?${query}`,
  );
  // an ad slot never disturbs the page: errors simply show nothing
  if (!ads.data?.items.length) return null;
  return (
    <section
      aria-label={t('sponsored')}
      className="mb-6 rounded-lg border border-dashed bg-slate-50 p-3"
    >
      <p className="mb-2 text-xs font-medium text-muted-foreground">{t('sponsored')}</p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {ads.data.items.map((a) => (
          <div
            key={a.token}
            onClickCapture={() =>
              void call(`/public/sponsored/${a.token}/click`, { method: 'POST' }).catch(
                () => undefined,
              )
            }
          >
            <ProductCard p={a.product} />
          </div>
        ))}
      </div>
    </section>
  );
}
