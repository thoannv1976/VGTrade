'use client';

import { useLocale } from '@/i18n/locale-provider';
import { useApi } from './use-api';

export interface Category {
  id: string;
  name: { en: string; vi?: string };
  parentId: string | null;
  path: string[];
  requiresLot: boolean;
  restricted: boolean;
  active: boolean;
  order: number;
}

/** Categories as an indented option list in tree order. */
export function useCategoryOptions() {
  const { locale } = useLocale();
  const res = useApi<Category[]>('/categories');
  const all = res.data ?? [];
  const label = (c: Category) => (locale === 'vi' ? c.name.vi || c.name.en : c.name.en);
  const out: { id: string; label: string; category: Category }[] = [];
  const walk = (parent: string | null, depth: number) => {
    all
      .filter((c) => c.parentId === parent)
      .sort((a, b) => a.order - b.order)
      .forEach((c) => {
        out.push({
          id: c.id,
          label: `${'  '.repeat(depth)}${depth ? '└ ' : ''}${label(c)}`,
          category: c,
        });
        walk(c.id, depth + 1);
      });
  };
  walk(null, 0);
  return { options: out, byId: new Map(all.map((c) => [c.id, c])), label, ...res };
}
