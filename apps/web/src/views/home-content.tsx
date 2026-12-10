'use client';

import Link from 'next/link';
import { useMessages, useTranslations } from 'next-intl';

export function HomeContent() {
  const t = useTranslations('home');
  const nav = useTranslations('nav');
  const pillars = (useMessages() as { home: { pillars: string[] } }).home.pillars;
  const centers = [
    { href: '/buyer', title: nav('buyer'), text: t('buyerText') },
    { href: '/seller', title: nav('seller'), text: t('sellerText') },
    { href: '/edu', title: nav('edu'), text: t('eduText') },
    { href: '/admin', title: nav('admin'), text: t('adminText') },
  ];
  return (
    <>
      <section className="bg-gradient-to-br from-brand via-brand-light to-brand text-white">
        <div className="mx-auto max-w-7xl px-4 py-20">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold">
            {t('eyebrow')}
          </p>
          <h1 className="mt-3 max-w-3xl text-4xl font-bold leading-tight sm:text-5xl">
            {t('title')}
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-white/80">{t('subtitle')}</p>
          <ul className="mt-8 flex flex-wrap gap-3">
            {pillars.map((p) => (
              <li key={p} className="rounded-full border border-white/25 px-4 py-1.5 text-sm">
                {p}
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-4 py-14">
        <h2 className="text-2xl font-bold text-brand">{t('centersTitle')}</h2>
        <p className="mt-1 text-slate-600">{t('centersSubtitle')}</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {centers.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <h3 className="font-semibold text-brand group-hover:text-vg-red">{c.title}</h3>
              <p className="mt-2 text-sm text-slate-600">{c.text}</p>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
