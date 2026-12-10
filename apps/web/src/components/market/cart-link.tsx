'use client';

import { ShoppingCart } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';

export const CART_EVENT = 'vgtrade:cart-changed';
export const notifyCartChanged = () => window.dispatchEvent(new Event(CART_EVENT));

/** Header cart icon with the number of lines. */
export function CartLink() {
  const t = useTranslations('nav');
  const { me, call } = useAuth();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (me?.status !== 'ACTIVE') return;
    const load = () =>
      call<{ lines: unknown[] }>('/cart')
        .then((c) => setCount(c.lines.length))
        .catch(() => undefined);
    load();
    window.addEventListener(CART_EVENT, load);
    return () => window.removeEventListener(CART_EVENT, load);
  }, [me?.status, call]);
  if (me?.status !== 'ACTIVE') return null;
  return (
    <Link
      href="/cart"
      className="relative rounded-md px-2 py-1.5 text-white/85 hover:bg-white/10"
      aria-label={t('cart')}
    >
      <ShoppingCart className="size-5" />
      {count ? (
        <span className="absolute -right-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-vg-red text-[10px] font-bold">
          {count}
        </span>
      ) : null}
    </Link>
  );
}
