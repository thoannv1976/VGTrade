import { describe, expect, it } from 'vitest';
import { orderEconomics, prorate } from '../commerce/economics.js';
import { lastMonths, vnMonth } from '../analytics/dashboard.service.js';
import { leadScore, pipeline } from '../crm/crm-rules.js';
import { adMetrics, committedMinor } from './ads.service.js';
import { type VoucherDoc, voucherDiscount, voucherState } from './voucher-rules.js';

const v = (over: Partial<VoucherDoc> = {}): VoucherDoc => ({
  companyId: 'c',
  tenantId: 't',
  classId: 'k',
  code: 'SAVE',
  type: 'PERCENT',
  percent: 15,
  amountMinor: null,
  currency: 'USD',
  minOrderMinor: 0,
  maxDiscountMinor: null,
  usageLimit: 2,
  perBuyerLimit: 1,
  productIds: [],
  startsAt: '2026-01-01T00:00:00.000Z',
  endsAt: '2026-02-01T00:00:00.000Z',
  status: 'ACTIVE',
  usedCount: 0,
  ...over,
});
const line = (productId: string, lineTotalMinor: number) => ({
  productId,
  lineTotalMinor,
  quoteCurrency: 'USD',
});
const same = (m: number) => m;
const during = Date.parse('2026-01-15T00:00:00Z');

describe('vouchers', () => {
  it('rounds percentages, respects the cap and never exceeds the eligible goods', () => {
    expect(voucherDiscount(v(), [line('a', 999)], same, 'USD')).toEqual({ discountMinor: 150 });
    expect(voucherDiscount(v({ maxDiscountMinor: 100 }), [line('a', 9999)], same, 'USD')).toEqual({
      discountMinor: 100,
    });
    const fixed = v({ type: 'FIXED', amountMinor: 5000, productIds: ['a'] });
    expect(voucherDiscount(fixed, [line('a', 1200), line('b', 9000)], same, 'USD')).toEqual({
      discountMinor: 1200,
    });
    expect(voucherDiscount(fixed, [line('b', 9000)], same, 'USD')).toEqual({
      issue: 'NOT_ELIGIBLE',
    });
  });

  it('explains why a voucher is unusable', () => {
    expect(voucherState(v(), 0, during)).toBeNull();
    expect(voucherState(v(), 1, during)).toBe('BUYER_LIMIT');
    expect(voucherState(v({ usedCount: 2 }), 0, during)).toBe('USED_UP');
    expect(voucherState(v(), 0, Date.parse('2026-02-01T00:00:00Z'))).toBe('EXPIRED');
    expect(voucherState(v(), 0, Date.parse('2025-12-31T00:00:00Z'))).toBe('NOT_STARTED');
  });
});

describe('order economics', () => {
  const order = {
    status: 'COMPLETED',
    paymentStatus: 'PAID',
    totalMinor: 3000,
    refundedMinor: 1500,
    settlement: { subtotalMinor: 2000, platformFeeMinor: 100 },
    fx: { rates: { USD: 1_000_000 } },
    items: [
      { productId: 'a', sku: 'A-1', quantity: 2, quoteCurrency: 'USD', lineTotalMinor: 1000 },
      { productId: null, sku: 'X', quantity: 1, quoteCurrency: 'USD', lineTotalMinor: 1000 },
    ],
  };
  it('uses variant costs, estimates unknown costs and scales with refunds', () => {
    const costs = new Map([
      ['a', { costPriceMinor: 900, currency: 'USD', variantCosts: { 'A-1': 200 } }],
    ]);
    // (2×200 + 60% of 1000) × 50% kept
    expect(orderEconomics(order, costs)).toEqual({
      revenue: 1000,
      cogs: 500,
      platformFee: 50,
      estimatedLines: 1,
    });
    expect(orderEconomics({ ...order, status: 'CANCELLED' }, costs)).toBeNull();
    expect(orderEconomics({ ...order, paymentStatus: 'UNPAID' }, costs)).toBeNull();
  });
  it('prorates huge amounts exactly', () => {
    expect(prorate(9_007_199_254_740_991, 1, 3)).toBe(3_002_399_751_580_330);
    expect(prorate(5, 1, 2)).toBe(3);
  });
});

describe('ads, CRM and calendar helpers', () => {
  it('reports no ratio without a denominator', () => {
    const none = {
      impressions: 0,
      clicks: 0,
      spentMinor: 0,
      conversions: 0,
      attributedRevenueMinor: 0,
    };
    expect(adMetrics(none)).toMatchObject({ ctrPct: null, avgCpcMinor: null, roas: null });
    const c = { budgetMinor: 500, spentMinor: 120, endsAt: '2026-02-01T00:00:00.000Z' };
    expect(committedMinor({ ...c, status: 'ACTIVE' }, during)).toBe(500);
    expect(committedMinor({ ...c, status: 'ENDED' }, during)).toBe(120);
    expect(committedMinor({ ...c, status: 'ACTIVE' }, Date.parse(c.endsAt))).toBe(120);
  });

  it('keeps lost leads in the conversion rates and out of the forecast', () => {
    const s = pipeline([
      { stage: 'LOST', reached: 2, valueUsdMinor: 100 },
      { stage: 'WON', reached: 4, valueUsdMinor: 300 },
      { stage: 'QUALIFIED', reached: 1, valueUsdMinor: 1000 },
      { stage: 'LEAD', reached: 0, valueUsdMinor: 0 },
    ]);
    expect(s.funnel.map((f) => f.reached)).toEqual([4, 3, 2, 1, 1]);
    expect(s).toMatchObject({ forecastUsdMinor: 250, winRatePct: 25, lost: 1 });
    expect(
      leadScore({
        type: 'IMPORTER',
        stage: 'LOST',
        valueUsdMinor: 9e9,
        nextFollowUpAt: null,
        lastActivityAt: null,
      }),
    ).toBe(0);
  });

  it('uses Vietnamese calendar months', () => {
    expect(vnMonth('2026-12-31T17:30:00Z')).toBe('2027-01');
    expect(lastMonths(3, new Date('2026-12-31T17:30:00Z'))).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
    ]);
  });
});
