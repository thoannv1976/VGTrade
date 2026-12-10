import { describe, expect, it } from 'vitest';
import { marketAllows, shippingQuote, zoneOf } from './shipping.js';

describe('simulated shipping', () => {
  it('maps countries to zones and EU markets', () => {
    expect(zoneOf('JP')).toBe('EAST_ASIA');
    expect(zoneOf('DE')).toBe('EUROPE');
    expect(marketAllows(['EU'], 'FR')).toBe(true);
    expect(marketAllows(['JP'], 'FR')).toBe(false);
  });

  it('charges per started kg, minimum 1 kg', () => {
    expect(shippingQuote('STANDARD', 'JP', 250).usdMinor).toBe(1100 + 350);
    expect(shippingQuote('EXPRESS', 'US', 2001).usdMinor).toBe(3800 + 1200 * 3);
  });
});
