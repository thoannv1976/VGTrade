'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { PageShell } from '@/components/require-auth';
import { useLocale } from '@/i18n/locale-provider';
import { useCategoryOptions } from '@/lib/use-categories';

export function CategoriesView() {
  const t = useTranslations('market');
  const { locale } = useLocale();
  const cats = useCategoryOptions();
  const all = cats.data ?? [];
  const name = (c: { name: { en: string; vi?: string } }) =>
    locale === 'vi' ? c.name.vi || c.name.en : c.name.en;
  const roots = all.filter((c) => c.parentId === null).sort((a, b) => a.order - b.order);
  return (
    <PageShell title={t('categoriesTitle')}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {roots.map((r) => (
          <div key={r.id} className="rounded-lg border bg-white p-5">
            <Link
              href={`/products?category=${r.id}`}
              className="text-lg font-semibold text-brand hover:underline"
            >
              {name(r)}
            </Link>
            <ul className="mt-2 space-y-1 text-sm">
              {all
                .filter((c) => c.parentId === r.id)
                .sort((a, b) => a.order - b.order)
                .map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/products?category=${c.id}`}
                      className="text-muted-foreground hover:text-brand hover:underline"
                    >
                      {name(c)}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </PageShell>
  );
}
