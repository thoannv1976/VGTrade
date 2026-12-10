'use client';

import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';

interface Suggest {
  terms: string[];
  products: { id: string; en: string; vi?: string }[];
}

/** Search input with debounced autocomplete (terms + product names). */
export function SearchBox({
  initial = '',
  onSearch,
}: {
  initial?: string;
  onSearch?: (q: string) => void;
}) {
  const t = useTranslations('market');
  const { call, me } = useAuth();
  const { locale } = useLocale();
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [sug, setSug] = useState<Suggest | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 2 || me?.status !== 'ACTIVE') return;
    timer.current = setTimeout(() => {
      call<Suggest>(`/public/suggest?q=${encodeURIComponent(q)}`)
        .then(setSug)
        .catch(() => setSug(null));
    }, 250);
    return () => clearTimeout(timer.current);
  }, [q, call, me?.status]);

  const go = (value: string) => {
    setOpen(false);
    if (onSearch) onSearch(value);
    else router.push(`/products?q=${encodeURIComponent(value)}`);
  };
  const last = q.trim().split(/\s+/).slice(0, -1).join(' ');

  return (
    <form
      className="relative flex w-full gap-2"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        go(q.trim());
      }}
    >
      <Input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={t('searchPlaceholder')}
        aria-label={t('search')}
        className="h-11 bg-white text-base text-foreground"
      />
      <Button type="submit" className="h-11 bg-vg-red px-5 hover:bg-vg-red/90">
        <Search className="size-4" /> {t('search')}
      </Button>
      {open && sug && (sug.terms.length || sug.products.length) ? (
        <ul className="absolute left-0 right-24 top-12 z-20 overflow-hidden rounded-md border bg-white text-sm text-foreground shadow-lg">
          {sug.terms.map((term) => (
            <li key={term}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left hover:bg-slate-50"
                onMouseDown={() => go(`${last} ${term}`.trim())}
              >
                <Search className="mr-2 inline size-3 text-muted-foreground" />
                {`${last} ${term}`.trim()}
              </button>
            </li>
          ))}
          {sug.products.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left hover:bg-slate-50"
                onMouseDown={() => router.push(`/products/${p.id}`)}
              >
                {locale === 'vi' ? p.vi || p.en : p.en}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}
