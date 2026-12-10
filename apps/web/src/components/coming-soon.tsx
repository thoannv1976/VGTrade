import Link from 'next/link';

export function ComingSoon({
  title,
  phase,
  description,
  items,
}: {
  title: string;
  phase: string;
  description: string;
  items: string[];
}) {
  return (
    <section className="mx-auto max-w-4xl px-4 py-16">
      <p className="text-sm font-semibold uppercase tracking-wide text-vg-red">{phase}</p>
      <h1 className="mt-2 text-3xl font-bold text-brand">{title}</h1>
      <p className="mt-3 text-slate-600">{description}</p>
      <ul className="mt-6 grid gap-2 sm:grid-cols-2">
        {items.map((item) => (
          <li
            key={item}
            className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
          >
            {item}
          </li>
        ))}
      </ul>
      <Link href="/" className="mt-8 inline-block text-sm font-medium text-brand underline">
        ← Back to marketplace
      </Link>
    </section>
  );
}
