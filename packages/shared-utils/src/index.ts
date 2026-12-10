/**
 * @vgtrade/shared-utils – small, dependency-free helpers.
 * Money is always handled as integer minor units.
 */

/** Number of minor-unit digits per ISO 4217 currency (defaults to 2). */
const MINOR_DIGITS: Record<string, number> = { JPY: 0, KRW: 0, VND: 0 };

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency] ?? 2;
}

export function assertMinor(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new RangeError(`Money must be a safe integer in minor units, got ${amountMinor}`);
  }
}

/** Parse a decimal string ("12.5") into minor units without floating point error. */
export function toMinor(decimal: string, currency: string): number {
  const digits = minorDigits(currency);
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(decimal.trim());
  if (!match) throw new RangeError(`Invalid decimal amount: ${decimal}`);
  const [, sign, whole = '0', frac = ''] = match;
  if (frac.length > digits) throw new RangeError(`Too many decimals for ${currency}: ${decimal}`);
  const value = Number(whole) * 10 ** digits + Number(frac.padEnd(digits, '0') || '0');
  assertMinor(value);
  return sign ? -value : value;
}

/** Format minor units for display, e.g. formatMoney(1250, 'USD', 'en') => "$12.50". */
export function formatMoney(amountMinor: number, currency: string, locale = 'en'): string {
  assertMinor(amountMinor);
  const digits = minorDigits(currency);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountMinor / 10 ** digits);
}

/**
 * Multiply a unit price by a quantity, exact integer maths.
 */
export function lineTotal(unitPriceMinor: number, quantity: number): number {
  assertMinor(unitPriceMinor);
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new RangeError('Invalid quantity');
  const total = unitPriceMinor * quantity;
  assertMinor(total);
  return total;
}

/**
 * Convert between currencies using a rate expressed as an integer-scaled ratio
 * (rateScaled / 10^rateScale) and round half-up to the target minor unit.
 */
export function convertMinor(
  amountMinor: number,
  from: string,
  to: string,
  rateScaled: number,
  rateScale = 6,
): number {
  assertMinor(amountMinor);
  const shift = minorDigits(to) - minorDigits(from);
  const num = BigInt(amountMinor) * BigInt(rateScaled) * 10n ** BigInt(Math.max(shift, 0));
  const den = 10n ** BigInt(rateScale) * 10n ** BigInt(Math.max(-shift, 0));
  const q = num / den;
  const r = num % den;
  const rounded = r * 2n >= den ? q + 1n : q;
  return Number(rounded);
}

/** Pick the wholesale tier unit price for a quantity (tiers: minQty ascending or not). */
export function tierUnitPrice(
  quantity: number,
  retailPriceMinor: number,
  tiers: ReadonlyArray<{ minQty: number; unitPriceMinor: number }>,
): number {
  let best = retailPriceMinor;
  let bestMin = -1;
  for (const t of tiers) {
    if (quantity >= t.minQty && t.minQty > bestMin) {
      best = t.unitPriceMinor;
      bestMin = t.minQty;
    }
  }
  return best;
}

/** URL slug: lowercase ASCII, Vietnamese diacritics removed. */
export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}
