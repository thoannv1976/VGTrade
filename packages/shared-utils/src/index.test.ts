import { describe, expect, it } from 'vitest';
import { convertMinor, formatMoney, lineTotal, slugify, tierUnitPrice, toMinor } from './index';

describe('money', () => {
  it('parses decimals exactly', () => {
    expect(toMinor('12.5', 'USD')).toBe(1250);
    expect(toMinor('0.1', 'USD') + toMinor('0.2', 'USD')).toBe(30);
    expect(toMinor('1500', 'JPY')).toBe(1500);
    expect(() => toMinor('1.234', 'USD')).toThrow();
    expect(() => toMinor('1.5', 'VND')).toThrow();
  });

  it('formats', () => {
    expect(formatMoney(1250, 'USD', 'en')).toBe('$12.50');
  });

  it('line totals are integers', () => {
    expect(lineTotal(550, 1000)).toBe(550000);
    expect(() => lineTotal(1.5, 2)).toThrow();
  });

  it('converts USD -> JPY and JPY -> USD with rounding', () => {
    // 1 USD = 150.25 JPY
    expect(convertMinor(1000, 'USD', 'JPY', 150_250_000)).toBe(1503); // $10.00 -> ¥1,502.5 -> 1503
    // 1 JPY = 0.006656 USD
    expect(convertMinor(1503, 'JPY', 'USD', 6_656)).toBe(1000);
  });

  it('picks wholesale tier (spec 19.2 example)', () => {
    const tiers = [
      { minQty: 20, unitPriceMinor: 1000 },
      { minQty: 100, unitPriceMinor: 800 },
      { minQty: 500, unitPriceMinor: 650 },
      { minQty: 1000, unitPriceMinor: 550 },
    ];
    expect(tierUnitPrice(5, 1200, tiers)).toBe(1200);
    expect(tierUnitPrice(99, 1200, tiers)).toBe(1000);
    expect(tierUnitPrice(500, 1200, tiers)).toBe(650);
    expect(tierUnitPrice(5000, 1200, tiers)).toBe(550);
  });
});

describe('slugify', () => {
  it('handles Vietnamese', () => {
    expect(slugify('Cà phê Đà Lạt – Xuất khẩu')).toBe('ca-phe-da-lat-xuat-khau');
    expect(slugify('Vietnam Global Coffee')).toBe('vietnam-global-coffee');
  });
});
