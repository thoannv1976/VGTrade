'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

/** One hue for magnitude everywhere; text always uses text colours. */
const MARK = '#2a78d6';

export function StatTile({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note?: string | null;
  tone?: 'good' | 'bad' | null;
}) {
  return (
    <div className="rounded-lg border bg-white p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {note ? (
        <p
          className={`mt-1 text-xs ${tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-red-700' : 'text-muted-foreground'}`}
        >
          {tone === 'good' ? '▲ ' : tone === 'bad' ? '▼ ' : ''}
          {note}
        </p>
      ) : null}
    </div>
  );
}

export interface Datum {
  key: string;
  label: string;
  value: number;
  /** Formatted value shown as the direct label. */
  text: string;
  /** Extra lines for the tooltip. */
  detail?: string[];
}

function Tooltip({ d, className }: { d: Datum; className: string }) {
  return (
    <div
      role="tooltip"
      className={`pointer-events-none absolute z-10 rounded-md border bg-white px-3 py-2 text-xs whitespace-nowrap shadow-md ${className}`}
    >
      <p className="font-semibold">{d.text}</p>
      <p className="text-muted-foreground">{d.label}</p>
      {d.detail?.map((x) => (
        <p key={x}>{x}</p>
      ))}
    </div>
  );
}

/** Columns over time. Only the highest and the latest value are labelled; hover for the rest. */
export function ColumnChart({ data, title }: { data: Datum[]; title: string }) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const peak = data.findIndex((d) => d.value === max);
  return (
    <div role="group" aria-label={title}>
      <div className="flex h-48 items-end border-b border-slate-300 pt-6">
        {data.map((d, i) => (
          <button
            key={d.key}
            type="button"
            aria-label={`${d.label}: ${[d.text, ...(d.detail ?? [])].join(', ')}`}
            className="relative flex h-full flex-1 items-end justify-center outline-none hover:bg-slate-50 focus-visible:bg-slate-100"
            onMouseEnter={() => setActive(d.key)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(d.key)}
            onBlur={() => setActive(null)}
          >
            <span
              className="relative w-6 rounded-t"
              style={{
                height: max ? `${(d.value / max) * 100}%` : 0,
                minHeight: d.value > 0 ? 2 : 0,
                background: MARK,
              }}
            >
              {d.value > 0 && (i === peak || i === data.length - 1) && active !== d.key ? (
                <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-xs whitespace-nowrap text-foreground">
                  {d.text}
                </span>
              ) : null}
            </span>
            {active === d.key ? (
              <Tooltip
                d={d}
                className={`top-0 ${i === 0 ? 'left-0' : i === data.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}
              />
            ) : null}
          </button>
        ))}
      </div>
      <div className="flex pt-1">
        {data.map((d) => (
          <span key={d.key} className="flex-1 text-center text-xs text-muted-foreground">
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Horizontal bars with the value at the tip (ranking, shares, funnel). */
export function BarList({ data, title }: { data: Datum[]; title: string }) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  return (
    <ul aria-label={title} className="space-y-1">
      {data.map((d) => (
        <li
          key={d.key}
          tabIndex={0}
          className="relative grid grid-cols-[7rem_1fr] items-center gap-2 rounded py-1 text-sm outline-none hover:bg-slate-50 focus-visible:bg-slate-100"
          onMouseEnter={() => setActive(d.key)}
          onMouseLeave={() => setActive(null)}
          onFocus={() => setActive(d.key)}
          onBlur={() => setActive(null)}
        >
          <span className="truncate text-muted-foreground">{d.label}</span>
          <span className="flex items-center gap-2 pr-20">
            <span
              className="h-4 rounded-r"
              style={{
                width: max ? `${(d.value / max) * 100}%` : 0,
                minWidth: d.value > 0 ? 2 : 0,
                background: MARK,
              }}
            />
            <span className="whitespace-nowrap">{d.text}</span>
          </span>
          {active === d.key && d.detail?.length ? (
            <Tooltip d={d} className="top-full right-0" />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Chart card with the same numbers available as a table. */
export function ChartCard({
  title,
  tableLabel,
  head,
  rows,
  empty,
  children,
}: {
  title: string;
  tableLabel: string;
  head: string[];
  rows: (string | number)[][];
  empty?: string | null;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {empty ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <>
            {children}
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground">{tableLabel}</summary>
              <table className="mt-2 w-full">
                <thead>
                  <tr>
                    {head.map((h, i) => (
                      <th key={h} className={`font-medium ${i ? 'text-right' : 'text-left'}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={String(r[0])} className="border-t">
                      {r.map((c, i) => (
                        <td key={i} className={`py-1 ${i ? 'text-right tabular-nums' : ''}`}>
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}
