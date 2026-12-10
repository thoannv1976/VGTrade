/**
 * Phase 5 acceptance tests – B2C commerce: cart (T08), checkout split by seller, no overselling
 * (T09), simulated payment via signed webhook (T10), duplicate webhooks (T11), refunds (T14),
 * live payments blocked in training (T23), shipping, cancellation and reviews.
 */
import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  activatedUser,
  api,
  createApp,
  csvBase64,
  makeSuperAdmin,
  resetEmulators,
} from './helpers.js';

let app: INestApplication;
const t: Record<string, string> = {};
const ids: Record<string, string> = {};
let seq = 0;
const key = (p = 'k') => `${p}-${Date.now()}-${++seq}-xyz`;
const SECRET = 'dev-only-simulator-secret-change-me';
const ADDRESS = {
  fullName: 'Jane Buyer',
  line1: '1 Market Street',
  city: 'San Francisco',
  postalCode: '94105',
  country: 'US',
  phone: '+1 415 555 0100',
  email: 'jane@example.test',
};
const PLAN = Object.fromEntries(
  [
    'valueProposition',
    'customerSegments',
    'channels',
    'customerRelationships',
    'revenueStreams',
    'keyResources',
    'keyActivities',
    'keyPartners',
    'costStructure',
    'exportPlan',
  ].map((k) => [k, `${k} – detailed answer for the export business plan.`]),
);
const DESC = 'Export quality product made in Vietnam, suitable for international buyers.';

async function activate(
  companyId: string | undefined,
  ceo: string | undefined,
  cmo: string | undefined,
) {
  await api(app, ceo)
    .patch(`/companies/${companyId}`, {
      industry: 'other',
      mainProducts: 'Export goods',
      targetMarkets: ['US'],
    })
    .expect(200);
  await api(app, cmo).put(`/companies/${companyId}/plan`, PLAN).expect(200);
  await api(app, ceo).post(`/companies/${companyId}/plan/submit`).expect(201);
  await api(app, t.l1).post(`/companies/${companyId}/plan/approve`, {}).expect(201);
  await api(app, ceo).post(`/companies/${companyId}/store/publish`).expect(201);
}

async function listed(
  ceo: string | undefined,
  companyId: string | undefined,
  body: Record<string, unknown>,
  stock = 0,
) {
  const res = await api(app, ceo)
    .post(`/companies/${companyId}/products`, { description: { en: DESC }, ...body })
    .expect(201);
  if (stock) {
    await api(app, ceo)
      .post(`/companies/${companyId}/inventory/transactions`, {
        type: 'RECEIPT',
        warehouseId: `${companyId}-main`,
        sku: body.sku,
        quantity: stock,
        lotNumber: 'L1',
        expiryDate: '2027-12-01',
      })
      .set('Idempotency-Key', key('rcpt'))
      .expect(201);
  }
  await api(app, ceo).post(`/products/${res.body.id}/submit`).expect(201);
  await api(app, t.l1).post(`/products/${res.body.id}/approve`, {}).expect(201);
  await api(app, ceo).post(`/products/${res.body.id}/publish`).expect(201);
  return res.body.id as string;
}

const product = async (id: string | undefined) =>
  (await api(app, t.l1).get(`/products/${id}`).expect(200)).body.product;
const checkout = (token: string | undefined, body: Record<string, unknown> = {}, k = key('chk')) =>
  api(app, token)
    .post('/checkout', {
      address: ADDRESS,
      shippingMethod: 'STANDARD',
      paymentMethod: 'SIMULATED_CARD',
      paymentCurrency: 'USD',
      ...body,
    })
    .set('Idempotency-Key', k);
const webhook = (raw: string, signature: string) =>
  request(app.getHttpServer())
    .post('/api/v1/webhooks/simulated')
    .set('content-type', 'application/json')
    .set('x-vgtrade-signature', signature)
    .send(raw);
const sign = (raw: string) => createHmac('sha256', SECRET).update(raw).digest('hex');

beforeAll(async () => {
  await resetEmulators();
  app = await createApp();
  t.sa = (await makeSuperAdmin(app, 'sa5@example.test')).token;
  const sa = api(app, t.sa);
  await sa.post('/admin/catalog/bootstrap').expect(201);
  await sa
    .post('/universities', { name: 'University A', shortName: 'UA', slug: 'uni-a' })
    .expect(201);
  await sa
    .post('/memberships', {
      email: 'ua5@example.test',
      scopeType: 'UNIVERSITY',
      scopeId: 'uni-a',
      roles: ['UNIVERSITY_ADMIN'],
    })
    .expect(201);
  const ua = api(app, (await activatedUser(app, 'ua5@example.test')).token);
  const sem = (
    await ua
      .post('/universities/uni-a/semesters', {
        code: 'S1',
        name: 'Semester 1',
        startDate: '2027-01-04',
        endDate: '2027-05-29',
      })
      .expect(201)
  ).body.id;
  const course = (
    await ua.post('/universities/uni-a/courses', { code: 'ECOM', name: 'E-commerce' }).expect(201)
  ).body.id;
  ids.c1 = (
    await ua
      .post('/universities/uni-a/classes', {
        code: 'P5C1',
        name: 'Class 1',
        semesterId: sem,
        courseId: course,
      })
      .expect(201)
  ).body.id;
  await ua
    .post('/memberships', {
      email: 'l1p5@example.test',
      scopeType: 'CLASS',
      scopeId: ids.c1,
      roles: ['LECTURER'],
    })
    .expect(201);
  t.l1 = (await activatedUser(app, 'l1p5@example.test')).token;
  const roles = ['CEO', 'CMO', 'CSO', 'COO', 'CFO'];
  const rows = Array.from({ length: 10 }, (_, i) => [
    `P5SV${i + 1}`,
    `Student ${i + 1}`,
    `p5sv${i + 1}@student.example.test`,
    `Group ${i < 5 ? 'A' : 'B'}`,
    i < 5 ? 'Alpha Coffee' : 'Beta Bamboo',
    roles[i % 5]!,
  ]);
  const csv = csvBase64([
    ['Student ID', 'Full name', 'Email', 'Group', 'Company', 'Role'],
    ...rows,
  ]);
  const preview = await api(app, t.l1)
    .post(`/classes/${ids.c1}/students/import/preview`, { fileName: 's.csv', contentBase64: csv })
    .expect(201);
  await api(app, t.l1)
    .post(`/classes/${ids.c1}/students/import/${preview.body.jobId}/commit`)
    .expect(201);
  await api(app, t.l1).post(`/classes/${ids.c1}/teams/from-import`).expect(201);
  for (const n of [1, 2, 3, 4, 5, 6, 7])
    t[`sv${n}`] = (await activatedUser(app, `p5sv${n}@student.example.test`)).token;
  const teams = (await api(app, t.l1).get(`/classes/${ids.c1}/teams`).expect(200)).body as {
    name: string;
    companyId: string;
  }[];
  ids.coA = teams.find((x) => x.name === 'Group A')!.companyId;
  ids.coB = teams.find((x) => x.name === 'Group B')!.companyId;
  await activate(ids.coA, t.sv1, t.sv2);
  await activate(ids.coB, t.sv6, t.sv7);
  ids.P1 = await listed(
    t.sv1,
    ids.coA,
    {
      sku: 'DRIP',
      name: { en: 'Drip Coffee' },
      categoryId: 'coffee',
      unit: 'box',
      currency: 'USD',
      retailPriceMinor: 1200,
      moq: 100,
      wholesaleTiers: [{ minQty: 100, unitPriceMinor: 800 }],
      weightGrams: 250,
      allowedMarkets: ['US', 'JP'],
      variants: [{ sku: 'DRIP-20', options: { pack: '20 bags' }, retailPriceMinor: 2200 }],
    },
    5,
  );
  ids.P2 = await listed(t.sv1, ids.coA, {
    sku: 'TEA',
    name: { en: 'Oolong Tea' },
    categoryId: 'tea',
    unit: 'pack',
    currency: 'USD',
    retailPriceMinor: 900,
    moq: 10,
    allowedMarkets: ['US', 'JP'],
    preorder: true,
  });
  ids.P3 = await listed(
    t.sv6,
    ids.coB,
    {
      sku: 'TRAY',
      name: { en: 'Bamboo Tray' },
      categoryId: 'bamboo-rattan',
      unit: 'piece',
      currency: 'EUR',
      retailPriceMinor: 920,
      moq: 50,
      allowedMarkets: ['EU', 'US'],
    },
    10,
  );
  ids.Pdraft = (
    await api(app, t.sv1)
      .post(`/companies/${ids.coA}/products`, {
        sku: 'HIDDEN',
        name: { en: 'Hidden' },
        categoryId: 'coffee',
        unit: 'box',
        currency: 'USD',
        retailPriceMinor: 100,
        moq: 1,
      })
      .expect(201)
  ).body.id;
  for (const b of ['b1', 'b2', 'b3'])
    t[b] = (await activatedUser(app, `${b}p5@buyer.example.test`)).token;
}, 300_000);

afterAll(async () => {
  await app?.close();
});

describe('cart (T08)', () => {
  it('prices lines on the server with quantity tiers and variants', async () => {
    let cart = await api(app, t.b1)
      .post('/cart/items', { productId: ids.P1, quantity: 2 })
      .expect(201);
    expect(cart.body.lines[0]).toMatchObject({
      sku: 'DRIP',
      unitPriceMinor: 1200,
      lineTotalMinor: 2400,
      issues: [],
    });
    cart = await api(app, t.b1)
      .post('/cart/items', { productId: ids.P1, quantity: 98 })
      .expect(201);
    expect(cart.body.lines[0]).toMatchObject({
      quantity: 100,
      unitPriceMinor: 800,
      lineTotalMinor: 80_000,
    });
    cart = await api(app, t.b1)
      .post('/cart/items', { productId: ids.P1, sku: 'drip-20', quantity: 1 })
      .expect(201);
    expect(cart.body.lines[1]).toMatchObject({ sku: 'DRIP-20', unitPriceMinor: 2200 });
    await api(app, t.b1)
      .post('/cart/items', { productId: ids.P1, sku: 'NOPE', quantity: 1 })
      .expect(422);
    await api(app, t.b1).post('/cart/items', { productId: ids.Pdraft, quantity: 1 }).expect(404);
  });

  it('flags lines that cannot ship to the destination or exceed stock', async () => {
    const res = await api(app, t.b1).get('/cart?country=DE').expect(200);
    expect(res.body.lines.find((l: { sku: string }) => l.sku === 'DRIP').issues).toEqual(
      expect.arrayContaining(['NOT_SHIPPED_TO_COUNTRY', 'INSUFFICIENT_STOCK']),
    );
  });

  it('students cannot buy from their own company', async () => {
    const r = await api(app, t.sv1)
      .post('/cart/items', { productId: ids.P1, quantity: 1 })
      .expect(409);
    expect(r.body.error.message).toMatch(/own company/);
  });

  it('updates and removes lines', async () => {
    await api(app, t.b1).patch(`/cart/items/${ids.P1}/DRIP`, { quantity: 3 }).expect(200);
    const res = await api(app, t.b1).delete(`/cart/items/${ids.P1}/DRIP-20`).expect(200);
    expect(
      res.body.lines.map((l: { sku: string; quantity: number }) => [l.sku, l.quantity]),
    ).toEqual([['DRIP', 3]]);
  });
});

describe('checkout & payment (T09, T10, T11, T23)', () => {
  it('T23: live payment methods are refused in training mode', async () => {
    const r = await checkout(t.b1, { paymentMethod: 'PAYPAL_LIVE' }).expect(403);
    expect(r.body.error.code).toBe('LIVE_MODE_DISABLED');
    await checkout(t.b1, { paymentMethod: 'CARD_LIVE' }).expect(403);
    await checkout(t.b1, { paymentMethod: 'PAYPAL_SANDBOX' }).expect(422);
    expect((await api(app, t.b1).get('/me/orders').expect(200)).body).toEqual([]);
  });

  it('splits a multi-seller cart into one order per seller, converts currency and holds stock', async () => {
    await api(app, t.b1).post('/cart/items', { productId: ids.P3, quantity: 2 }).expect(201);
    const k = key('chk');
    const res = await checkout(t.b1, { paymentCurrency: 'EUR' }, k).expect(201);
    ids.g1 = res.body.groupId;
    ids.pay1 = res.body.payment.id;
    const byCo = Object.fromEntries(
      res.body.orders.map((o: { companyId: string }) => [o.companyId, o]),
    );
    ids.oA = byCo[ids.coA!].id;
    ids.oB = byCo[ids.coB!].id;
    // A: 3 × $12 = $36 → €33.12; shipping US standard 1 kg = $26 → €23.92
    expect(byCo[ids.coA!]).toMatchObject({
      subtotalMinor: 3312,
      shippingMinor: 2392,
      totalMinor: 5704,
      paymentCurrency: 'EUR',
      status: 'PENDING',
      paymentStatus: 'UNPAID',
      shippingStatus: 'NOT_READY',
    });
    expect(byCo[ids.coA!].settlement).toMatchObject({
      currency: 'USD',
      subtotalMinor: 3600,
      shippingMinor: 2600,
      platformFeeMinor: 180,
    });
    expect(byCo[ids.coA!].fx.rates.EUR).toBe(920_000);
    // B: 2 × €9.20 = €18.40 + €23.92
    expect(byCo[ids.coB!]).toMatchObject({ subtotalMinor: 1840, totalMinor: 4232 });
    expect(res.body.payment).toMatchObject({
      amountMinor: 9936,
      currency: 'EUR',
      status: 'PENDING',
      provider: 'SIMULATED',
    });
    expect((await product(ids.P1)).stockAvailable).toBe(2);
    expect((await api(app, t.b1).get('/cart').expect(200)).body.lines).toEqual([]);
    // idempotent replay: same checkout, no second hold
    const again = await checkout(t.b1, { paymentCurrency: 'EUR' }, k).expect(201);
    expect(again.body).toMatchObject({ replayed: true, groupId: ids.g1 });
    expect((await product(ids.P1)).stockAvailable).toBe(2);
  });

  it('T10: coming back to a "success" page does not mark anything paid; only the verified webhook does', async () => {
    const before = await api(app, t.b1).get(`/orders/${ids.oA}`).expect(200);
    expect(before.body.order.paymentStatus).toBe('UNPAID');
    const pay = (await api(app, t.b1).get(`/payments/${ids.pay1}`).expect(200)).body;
    // forged signature
    const forged = JSON.stringify({
      id: 'evt_forged',
      type: 'payment.succeeded',
      data: {
        providerPaymentId: pay.providerPaymentId,
        amountMinor: pay.amountMinor,
        currency: 'EUR',
      },
    });
    await webhook(forged, 'a'.repeat(64)).expect(401);
    // correctly signed but wrong amount
    const cheap = JSON.stringify({
      id: 'evt_cheap',
      type: 'payment.succeeded',
      data: { providerPaymentId: pay.providerPaymentId, amountMinor: 1, currency: 'EUR' },
    });
    await webhook(cheap, sign(cheap)).expect(400);
    expect((await api(app, t.b1).get(`/payments/${ids.pay1}`).expect(200)).body.status).toBe(
      'PENDING',
    );
    // another buyer cannot drive this payment
    await api(app, t.b2).post(`/payments/${ids.pay1}/simulate`, { outcome: 'SUCCESS' }).expect(404);
    const res = await api(app, t.b1)
      .post(`/payments/${ids.pay1}/simulate`, { outcome: 'SUCCESS' })
      .expect(201);
    expect(res.body.status).toBe('PAID');
    const after = await api(app, t.b1).get(`/orders/${ids.oA}`).expect(200);
    expect(after.body.order).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' });
  });

  it('T09: two buyers race for the last units – exactly one checkout succeeds', async () => {
    for (const b of ['b2', 'b3'])
      await api(app, t[b]).post('/cart/items', { productId: ids.P1, quantity: 2 }).expect(201);
    const results = await Promise.all([checkout(t.b2), checkout(t.b3)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = results.find((r) => r.status === 201)!;
    ids.g2 = winner.body.groupId;
    ids.winnerToken = results[0]!.status === 201 ? 'b2' : 'b3';
    ids.loserToken = ids.winnerToken === 'b2' ? 'b3' : 'b2';
    expect((await product(ids.P1)).stockAvailable).toBe(0);
    expect((await product(ids.P1)).status).toBe('OUT_OF_STOCK');
  });

  it('T11: a duplicated webhook is processed only once', async () => {
    const g = (await api(app, t[ids.winnerToken!]).get(`/checkouts/${ids.g2}`).expect(200)).body;
    const raw = JSON.stringify({
      id: 'evt_dup_1',
      type: 'payment.succeeded',
      createdAt: new Date().toISOString(),
      data: {
        providerPaymentId: g.payment.providerPaymentId,
        amountMinor: g.payment.amountMinor,
        currency: g.payment.currency,
      },
    });
    const first = await webhook(raw, sign(raw)).expect(201);
    const second = await webhook(raw, sign(raw)).expect(201);
    expect(first.body.duplicate).toBe(false);
    expect(second.body.duplicate).toBe(true);
    const ledger = await api(app, t.sv5).get(`/companies/${ids.coA}/orders`).expect(200);
    const paid = ledger.body.filter((o: { groupId: string }) => o.groupId === ids.g2);
    expect(paid[0].paymentStatus).toBe('PAID');
  });

  it('a failed payment cancels the orders and releases held stock (pre-order)', async () => {
    await api(app, t[ids.loserToken!]).delete(`/cart/items/${ids.P1}/DRIP`).expect(200); // left over from the lost race
    await api(app, t[ids.loserToken!])
      .post('/cart/items', { productId: ids.P2, quantity: 1 })
      .expect(201);
    const res = await checkout(t[ids.loserToken!]).expect(201);
    expect((await product(ids.P2)).stockAvailable).toBe(-1); // pre-order hold
    const sim = await api(app, t[ids.loserToken!])
      .post(`/payments/${res.body.payment.id}/simulate`, { outcome: 'FAILURE' })
      .expect(201);
    expect(sim.body.status).toBe('FAILED');
    const o = await api(app, t[ids.loserToken!])
      .get(`/orders/${res.body.orders[0].id}`)
      .expect(200);
    expect(o.body.order).toMatchObject({ status: 'CANCELLED', paymentStatus: 'FAILED' });
    expect((await product(ids.P2)).stockAvailable).toBe(0);
  });

  it('an unpaid checkout can be abandoned by the buyer', async () => {
    await api(app, t[ids.loserToken!])
      .post('/cart/items', { productId: ids.P3, quantity: 1 })
      .expect(201);
    const res = await checkout(t[ids.loserToken!]).expect(201);
    expect((await product(ids.P3)).stockAvailable).toBe(7);
    await api(app, t[ids.loserToken!]).post(`/checkouts/${res.body.groupId}/cancel`).expect(201);
    expect((await product(ids.P3)).stockAvailable).toBe(8);
  });
});

describe('order fulfilment, tracking and reviews', () => {
  it('orders are private to the buyer and the seller company', async () => {
    await api(app, t.b2).get(`/orders/${ids.oA}`).expect(404);
    await api(app, t.sv6).get(`/orders/${ids.oA}`).expect(404); // other company
    await api(app, t.sv6).get(`/companies/${ids.coA}/orders`).expect(403);
    await api(app, t.l1).get(`/orders/${ids.oA}`).expect(200); // lecturer of the class
    expect((await api(app, t.b1).get('/me/orders').expect(200)).body).toHaveLength(2);
  });

  it('follows the seller position matrix: CSO processes, COO ships, stock is issued from the hold', async () => {
    await api(app, t.sv2).post(`/orders/${ids.oA}/process`).expect(403); // CMO
    const proc = await api(app, t.sv3).post(`/orders/${ids.oA}/process`).expect(201);
    expect(proc.body.order).toMatchObject({ status: 'PROCESSING', shippingStatus: 'PREPARING' });
    await api(app, t.sv3).post(`/orders/${ids.oA}/ship`, { carrier: 'DHL' }).expect(403); // CSO: no logistics
    const shipped = await api(app, t.sv4)
      .post(`/orders/${ids.oA}/ship`, { carrier: 'DHL' })
      .expect(201);
    expect(shipped.body.order.shippingStatus).toBe('IN_TRANSIT');
    expect(shipped.body.shipment.trackingNumber).toMatch(/^DHL-SIM-/);
    const inv = await api(app, t.sv1).get(`/companies/${ids.coA}/inventory`).expect(200);
    expect(inv.body.rows.find((r: { sku: string }) => r.sku === 'DRIP')).toMatchObject({
      onHand: 2,
      reserved: 2,
    });
  });

  it('reviews need a delivered order; the simulated carrier delivers', async () => {
    await api(app, t.b1)
      .post(`/orders/${ids.oA}/reviews`, { productId: ids.P1, rating: 5 })
      .expect(409);
    await api(app, t.b1).post(`/orders/${ids.oA}/shipment/advance`).expect(403);
    await api(app, t.sv4).post(`/orders/${ids.oA}/shipment/advance`).expect(201);
    const done = await api(app, t.l1).post(`/orders/${ids.oA}/shipment/advance`).expect(201); // lecturer simulation
    expect(done.body.order).toMatchObject({ status: 'COMPLETED', shippingStatus: 'DELIVERED' });
    const track = await api(app, t.b1).get(`/orders/${ids.oA}/tracking`).expect(200);
    expect(track.body.events.map((e: { status: string }) => e.status)).toEqual([
      'PICKED_UP',
      'IN_TRANSIT',
      'CUSTOMS_CLEARANCE',
      'DELIVERED',
    ]);
    await api(app, t.b1)
      .post(`/orders/${ids.oA}/reviews`, { productId: ids.P1, rating: 5, comment: 'Great aroma' })
      .expect(201);
    await api(app, t.b1)
      .post(`/orders/${ids.oA}/reviews`, { productId: ids.P1, rating: 1 })
      .expect(409);
    await api(app, t.b2)
      .post(`/orders/${ids.oA}/reviews`, { productId: ids.P1, rating: 1 })
      .expect(404);
    const reviews = await api(app, t.b2).get(`/public/products/${ids.P1}/reviews`).expect(200);
    expect(reviews.body[0]).toMatchObject({ rating: 5, verifiedPurchase: true });
    expect(JSON.stringify(reviews.body)).not.toContain('buyerUid');
    const detail = await api(app, t.b2).get(`/public/products/${ids.P1}`).expect(200);
    expect(detail.body.product).toMatchObject({ ratingAvg: 5, ratingCount: 1 });
  });

  it('T14: refunds check permission and amount, are idempotent and close the return', async () => {
    await api(app, t.b1)
      .post(`/orders/${ids.oA}/return-request`, { reason: 'Damaged boxes on arrival' })
      .expect(201);
    await api(app, t.sv2)
      .post(`/orders/${ids.oA}/refunds`, { amountMinor: 1000, reason: 'partial' })
      .set('Idempotency-Key', key('rf'))
      .expect(403); // CMO
    await api(app, t.sv5)
      .post(`/orders/${ids.oA}/refunds`, { amountMinor: 999_999, reason: 'too much' })
      .set('Idempotency-Key', key('rf'))
      .expect(422); // CFO
    const k = key('rf');
    const part = await api(app, t.sv5)
      .post(`/orders/${ids.oA}/refunds`, { amountMinor: 1000, reason: 'Damaged boxes' })
      .set('Idempotency-Key', k)
      .expect(201);
    const replay = await api(app, t.sv5)
      .post(`/orders/${ids.oA}/refunds`, { amountMinor: 1000, reason: 'Damaged boxes' })
      .set('Idempotency-Key', k)
      .expect(201);
    expect(replay.body).toMatchObject({ replayed: true, refund: { id: part.body.refund.id } });
    await api(app, t.sv5)
      .post(`/orders/${ids.oA}/refunds`, { amountMinor: 4704, reason: 'Rest' })
      .set('Idempotency-Key', key('rf'))
      .expect(201);
    const o = await api(app, t.b1).get(`/orders/${ids.oA}`).expect(200);
    expect(o.body.order).toMatchObject({
      refundedMinor: 5704,
      paymentStatus: 'REFUNDED',
      status: 'RETURNED',
    });
  });

  it('a paid order cancelled by the buyer before processing is refunded and restocked', async () => {
    const before = (await product(ids.P3)).stockAvailable;
    const res = await api(app, t.b1)
      .post(`/orders/${ids.oB}/cancel`, { reason: 'Changed my mind' })
      .expect(201);
    expect(res.body.order).toMatchObject({
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
      refundedMinor: 4232,
    });
    expect((await product(ids.P3)).stockAvailable).toBe(before + 2);
    await api(app, t.b1).post(`/orders/${ids.oB}/cancel`, {}).expect(409);
  });
});
