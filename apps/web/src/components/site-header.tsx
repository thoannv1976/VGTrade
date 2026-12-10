import Link from 'next/link';
import { ModeBadge } from './mode-badge';

const NAV = [
  { href: '/', label: 'Marketplace' },
  { href: '/buyer', label: 'Buyer Center' },
  { href: '/seller', label: 'Seller Center' },
  { href: '/edu', label: 'Education' },
  { href: '/admin', label: 'Admin' },
];

export function SiteHeader() {
  return (
    <header className="bg-brand text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-accent text-sm">VG</span>
          VGTrade
        </Link>
        <ModeBadge />
        <nav aria-label="Main" className="ml-auto flex flex-wrap gap-1 text-sm">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-md px-3 py-1.5 text-white/85 hover:bg-white/10 hover:text-white"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
