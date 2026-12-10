import { formatMoney, minorDigits, toMinor } from '@vgtrade/shared-utils';

/** Display integer minor units, e.g. 1250 USD → "$12.50". */
export function fmt(minor: number | null | undefined, currency: string, locale = 'en'): string {
  if (minor === null || minor === undefined) return '';
  return formatMoney(minor, currency, locale === 'vi' ? 'vi-VN' : 'en-US');
}

/** Minor units → editable decimal string ("12.50"). */
export function toInput(minor: number | null | undefined, currency: string): string {
  if (minor === null || minor === undefined) return '';
  const d = minorDigits(currency);
  return (minor / 10 ** d).toFixed(d);
}

/** Decimal string → minor units, exact; null when empty/invalid. */
export function fromInput(value: string, currency: string): number | null {
  const v = value.trim().replace(/,/g, '');
  if (!v) return null;
  try {
    return toMinor(v, currency);
  } catch {
    return null;
  }
}
