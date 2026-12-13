import { convertViaBase } from '@vgtrade/shared-utils';

/** amount × num / den in exact integer arithmetic, rounded half up (non-negative inputs). */
export function prorate(amount: number, num: number, den: number): number {
  if (den <= 0) return 0;
  const d = BigInt(den);
  return Number((BigInt(amount) * BigInt(num) * 2n + d) / (2n * d));
}

export interface ProductCost {
  costPriceMinor: number;
  currency: string;
  variantCosts?: Record<string, number>;
}

export interface OrderEconomics {
  /** Net goods revenue in USD minor units: after vouchers and refunds, without shipping. */
  revenue: number;
  cogs: number;
  platformFee: number;
  /** Lines without a recorded cost price (cost estimated at 60% of the line value). */
  estimatedLines: number;
}

/**
 * One formula for the dashboard and the class leaderboard. Returns null for orders that do not
 * count as sales (unpaid or cancelled).
 */
export function orderEconomics(
  o: FirebaseFirestore.DocumentData,
  costOf: ReadonlyMap<string, ProductCost>,
  materialCostPct = 0,
): OrderEconomics | null {
  if (o.status === 'CANCELLED') return null;
  if (!['PAID', 'REFUNDED'].includes(o.paymentStatus as string)) return null;
  const total = o.totalMinor as number;
  const kept = Math.max(0, total - ((o.refundedMinor as number | undefined) ?? 0));
  const st = o.settlement as { subtotalMinor: number; platformFeeMinor: number };
  const rates = (o.fx as { rates: Record<string, number> }).rates;
  let cogs = 0;
  let estimatedLines = 0;
  for (const it of o.items as {
    productId: string | null;
    sku: string;
    quantity: number;
    quoteCurrency: string;
    lineTotalMinor: number;
  }[]) {
    const c = it.productId ? costOf.get(it.productId) : undefined;
    const known = c
      ? convertViaBase(
          (c.variantCosts?.[it.sku] ?? c.costPriceMinor) * it.quantity,
          c.currency,
          'USD',
          rates,
        )
      : null;
    if (known === null) {
      estimatedLines++;
      cogs += prorate(
        convertViaBase(it.lineTotalMinor, it.quoteCurrency, 'USD', rates) ?? 0,
        60,
        100,
      );
    } else cogs += known;
  }
  return {
    revenue: prorate(st.subtotalMinor, kept, total),
    cogs: prorate(prorate(cogs, 100 + materialCostPct, 100), kept, total),
    platformFee: prorate(st.platformFeeMinor, kept, total),
    estimatedLines,
  };
}
