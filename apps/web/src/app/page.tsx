import Link from 'next/link';

const CENTERS = [
  {
    href: '/buyer',
    title: 'Buyer Center',
    text: 'Cart, orders, RFQs and quotations for international retail and wholesale buyers.',
  },
  {
    href: '/seller',
    title: 'Seller Center',
    text: 'Run an export company: storefront, products, inventory, orders, RFQ, marketing and finance.',
  },
  {
    href: '/edu',
    title: 'Education Center',
    text: 'Lecturers manage classes, student teams, companies, assignments, rubrics and simulations.',
  },
  {
    href: '/admin',
    title: 'Platform Admin',
    text: 'Universities, users, roles, categories, moderation, markets and exchange rates.',
  },
];

const PILLARS = ['Verified Suppliers', 'B2B Wholesale & RFQ', 'B2C Retail', 'Global Shipping'];

export default function HomePage() {
  return (
    <>
      <section className="bg-gradient-to-br from-brand via-brand-light to-brand text-white">
        <div className="mx-auto max-w-7xl px-4 py-20">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold">
            Discover Vietnam
          </p>
          <h1 className="mt-3 max-w-3xl text-4xl font-bold leading-tight sm:text-5xl">
            Vietnamese Products. Global Opportunities.
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-white/80">
            Connect with Vietnamese manufacturers and export-ready suppliers – from coffee and
            handicrafts to textiles and green products.
          </p>
          <ul className="mt-8 flex flex-wrap gap-3">
            {PILLARS.map((p) => (
              <li key={p} className="rounded-full border border-white/25 px-4 py-1.5 text-sm">
                {p}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14">
        <h2 className="text-2xl font-bold text-brand">Platform centers</h2>
        <p className="mt-1 text-slate-600">
          The marketplace catalogue opens in phase 4. Centers below are being built phase by phase.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CENTERS.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <h3 className="font-semibold text-brand group-hover:text-accent">{c.title}</h3>
              <p className="mt-2 text-sm text-slate-600">{c.text}</p>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
