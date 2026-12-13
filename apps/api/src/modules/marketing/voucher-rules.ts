import { prorate } from '../commerce/economics.js';

export interface VoucherDoc {
  companyId: string;
  tenantId: string;
  classId: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  percent: number | null;
  amountMinor: number | null;
  currency: string;
  minOrderMinor: number;
  maxDiscountMinor: number | null;
  usageLimit: number;
  perBuyerLimit: number;
  productIds: string[];
  startsAt: string;
  endsAt: string;
  status: 'ACTIVE' | 'PAUSED';
  usedCount: number;
}

export type VoucherIssue =
  | 'NOT_FOUND'
  | 'PAUSED'
  | 'NOT_STARTED'
  | 'EXPIRED'
  | 'USED_UP'
  | 'BUYER_LIMIT'
  | 'NOT_ELIGIBLE'
  | 'MIN_ORDER'
  | 'NOT_COMBINABLE';

/** Why a voucher cannot be used right now, or null when it can. */
export function voucherState(
  v: VoucherDoc,
  usedByBuyer: number,
  now = Date.now(),
): VoucherIssue | null {
  if (v.status !== 'ACTIVE') return 'PAUSED';
  if (new Date(v.startsAt).getTime() > now) return 'NOT_STARTED';
  if (new Date(v.endsAt).getTime() <= now) return 'EXPIRED';
  if (v.usedCount >= v.usageLimit) return 'USED_UP';
  if (usedByBuyer >= v.perBuyerLimit) return 'BUYER_LIMIT';
  return null;
}

/**
 * Discount for a set of lines in any target currency. `conv` converts minor units; the discount
 * never exceeds the eligible goods value and never touches shipping.
 */
export function voucherDiscount(
  v: VoucherDoc,
  lines: { productId: string; lineTotalMinor: number; quoteCurrency: string }[],
  conv: (minor: number, from: string, to: string) => number,
  target: string,
): { issue: VoucherIssue } | { discountMinor: number } {
  const eligible = v.productIds.length
    ? lines.filter((l) => v.productIds.includes(l.productId))
    : lines;
  if (!eligible.length) return { issue: 'NOT_ELIGIBLE' };
  const sum = (cur: string) =>
    eligible.reduce((s, l) => s + conv(l.lineTotalMinor, l.quoteCurrency, cur), 0);
  if (sum(v.currency) < v.minOrderMinor) return { issue: 'MIN_ORDER' };
  const base = sum(target);
  let d =
    v.type === 'PERCENT'
      ? prorate(base, v.percent ?? 0, 100)
      : conv(v.amountMinor ?? 0, v.currency, target);
  if (v.maxDiscountMinor !== null) d = Math.min(d, conv(v.maxDiscountMinor, v.currency, target));
  return { discountMinor: Math.max(0, Math.min(d, base)) };
}
