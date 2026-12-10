/**
 * Simulated international shipping (spec 25): zone-based rate table in USD minor units.
 * Real carrier APIs (DHL, FedEx, UPS, EMS, Vietnam Post) plug in behind LogisticsProvider in V2.
 */
export const EU_COUNTRIES = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
];

export type Zone =
  'DOMESTIC' | 'ASEAN' | 'EAST_ASIA' | 'EUROPE' | 'NORTH_AMERICA' | 'OCEANIA' | 'REST';

export function zoneOf(country: string): Zone {
  if (country === 'VN') return 'DOMESTIC';
  if (['SG', 'TH', 'PH', 'MY', 'ID', 'KH', 'LA', 'MM', 'BN'].includes(country)) return 'ASEAN';
  if (['JP', 'KR', 'CN', 'HK', 'TW', 'MO'].includes(country)) return 'EAST_ASIA';
  if ([...EU_COUNTRIES, 'GB', 'CH', 'NO', 'IS'].includes(country)) return 'EUROPE';
  if (['US', 'CA', 'MX'].includes(country)) return 'NORTH_AMERICA';
  if (['AU', 'NZ'].includes(country)) return 'OCEANIA';
  return 'REST';
}

/** Can a product listed for `markets` be shipped to `country`? ('EU' covers every member state.) */
export function marketAllows(markets: readonly string[], country: string): boolean {
  return markets.includes(country) || (markets.includes('EU') && EU_COUNTRIES.includes(country));
}

const RATES: Record<
  'EXPRESS' | 'STANDARD',
  Record<Zone, { base: number; perKg: number; days: number }>
> = {
  EXPRESS: {
    DOMESTIC: { base: 300, perKg: 100, days: 2 },
    ASEAN: { base: 1800, perKg: 600, days: 4 },
    EAST_ASIA: { base: 2200, perKg: 700, days: 4 },
    EUROPE: { base: 3500, perKg: 1100, days: 5 },
    NORTH_AMERICA: { base: 3800, perKg: 1200, days: 5 },
    OCEANIA: { base: 3200, perKg: 1000, days: 5 },
    REST: { base: 4000, perKg: 1300, days: 7 },
  },
  STANDARD: {
    DOMESTIC: { base: 150, perKg: 50, days: 4 },
    ASEAN: { base: 900, perKg: 300, days: 10 },
    EAST_ASIA: { base: 1100, perKg: 350, days: 12 },
    EUROPE: { base: 1800, perKg: 550, days: 18 },
    NORTH_AMERICA: { base: 2000, perKg: 600, days: 20 },
    OCEANIA: { base: 1600, perKg: 500, days: 16 },
    REST: { base: 2200, perKg: 700, days: 25 },
  },
};

export const DEFAULT_CARRIER = { EXPRESS: 'DHL', STANDARD: 'EMS' } as const;
export const DEFAULT_WEIGHT_GRAMS = 500;

export function shippingQuote(
  method: 'EXPRESS' | 'STANDARD',
  country: string,
  weightGrams: number,
) {
  const zone = zoneOf(country);
  const r = RATES[method][zone];
  const kg = Math.max(1, Math.ceil(weightGrams / 1000));
  return {
    zone,
    method,
    carrier: DEFAULT_CARRIER[method],
    usdMinor: r.base + r.perKg * kg,
    chargeableKg: kg,
    transitDays: r.days,
  };
}
