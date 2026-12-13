'use client';

import { ChevronDown, Globe, LogOut, User } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { type AppLocale, useLocale } from '@/i18n/locale-provider';
import { useAuth } from '@/lib/auth-context';
import { DISPLAY_CURRENCIES, useCurrency } from '@/lib/currency';
import { isAdmin } from '@/lib/roles';
import { CartLink } from './market/cart-link';
import { NotificationBell } from './market/notification-bell';
import { ModeBadge } from './mode-badge';

export function SiteHeader() {
  const t = useTranslations('nav');
  const { user, me, memberships, signOut } = useAuth();
  const { locale, setLocale } = useLocale();
  const { currency, setCurrency } = useCurrency();
  const router = useRouter();

  const nav = [
    { href: '/', label: t('marketplace') },
    { href: '/products', label: t('products') },
    { href: '/suppliers', label: t('suppliers') },
    { href: '/buyer', label: t('buyer') },
    { href: '/seller', label: t('seller') },
    { href: '/edu', label: t('edu') },
    ...(me && isAdmin(me, memberships) ? [{ href: '/admin', label: t('admin') }] : []),
  ];

  return (
    <header className="bg-brand text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-vg-red text-sm">VG</span>
          VGTrade
        </Link>
        <ModeBadge />
        <nav aria-label="Main" className="ml-auto flex flex-wrap items-center gap-1 text-sm">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-1.5 text-white/85 hover:bg-white/10 hover:text-white"
            >
              {item.label}
            </Link>
          ))}
          <label className="flex items-center gap-1 rounded-md px-2 py-1.5 text-white/85 hover:bg-white/10">
            <Globe className="size-4" aria-hidden />
            <span className="sr-only">Language</span>
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as AppLocale)}
              className="bg-transparent text-sm outline-none [&>option]:text-slate-900"
            >
              <option value="en">EN</option>
              <option value="vi">VI</option>
            </select>
          </label>
          <label className="rounded-md px-2 py-1.5 text-white/85 hover:bg-white/10">
            <span className="sr-only">Currency</span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="bg-transparent text-sm outline-none [&>option]:text-slate-900"
            >
              {DISPLAY_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <NotificationBell />
          <CartLink />
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-1 rounded-md px-3 py-1.5 text-white/90 outline-none hover:bg-white/10">
                <User className="size-4" aria-hidden />
                <span className="max-w-40 truncate">{me?.fullName ?? user.email}</span>
                <ChevronDown className="size-3" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-xs text-muted-foreground">
                    {user.email}
                  </DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push('/account')}>
                  {t('account')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={async () => {
                    await signOut();
                    // full page load: forms and data of this person must not stay in memory
                    // for the next one on a shared computer
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intended
                    window.location.assign('/');
                  }}
                >
                  <LogOut className="size-4" aria-hidden /> {t('signOut')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link
              href="/login"
              className="rounded-md bg-white px-3 py-1.5 font-medium text-brand hover:bg-white/90"
            >
              {t('signIn')}
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
