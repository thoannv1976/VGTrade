/**
 * Phase 9 acceptance tests – vouchers at checkout, sponsored products paid from the virtual ad
 * budget, CRM pipeline driven by real quotations, role-based seller dashboard and platform
 * administration (moderation queue, company suspension, simulated vs real GMV).
 */
import type { INestApplication } from '@nestjs/common';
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

/** Create a class with a lecturer and imported students grouped into companies. */
async function makeClass(
  ua: ReturnType<typeof api>,
  sem: string,
  course: string,
  code: string,
  lecturer: string,
  students: { prefix: string; groups: { name: string; company: string; size: number }[] },
) {
  const classId = (
    await ua
      .post('/universities/uni-a/classes', { code, name: code, semesterId: sem, courseId: course })
      .expect(201)
  ).body.id as string;
  await ua
    .post('/memberships', {
      email: lecturer,
      scopeType: 'CLASS',
      scopeId: classId,
      roles: ['LECTURER'],
    })
    .expect(201);
  const lt = (await activatedUser(app, lecturer)).token;
  const roles = ['CEO', 'CMO', 'CSO', 'COO', 'CFO'];
  const rows: string[][] = [];
  let n = 0;
  for (const g of students.groups)
    for (let i = 0; i < g.size; i++) {
      n++;
      rows.push([
        `${students.prefix.toUpperCase()}${n}`,
        `Student ${n}`,
        `${students.prefix}${n}@student.example.test`,
        g.name,
        g.company,
        roles[i % 5]!,
      ]);
    }
  const csv = csvBase64([
    ['Student ID', 'Full name', 'Email', 'Group', 'Company', 'Role'],
    ...rows,
  ]);
  const preview = await api(app, lt)
    .post(`/classes/${classId}/students/import/preview`, { fileName: 's.csv', contentBase64: csv })
    .expect(201);
  await api(app, lt)
    .post(`/classes/${classId}/students/import/${preview.body.jobId}/commit`)
    .expect(201);
  await api(app, lt).post(`/classes/${classId}/teams/from-import`).expect(201);
  const teams = (await api(app, lt).get(`/classes/${classId}/teams`).expect(200)).body as {
    name: string;
    companyId: string;
  }[];
  return { classId, lt, teams };
}

beforeAll(async () => {
  await resetEmulators();
  app = await createApp();
  t.sa = (await makeSuperAdmin(app, 'sa9@example.test')).token;
  const sa = api(app, t.sa);
  await sa.post('/admin/catalog/bootstrap').expect(201);
  await sa
    .post('/universities', { name: 'University A', shortName: 'UA', slug: 'uni-a' })
    .expect(201);
  await sa
    .post('/memberships', {
      email: 'ua9@example.test',
      scopeType: 'UNIVERSITY',
      scopeId: 'uni-a',
      roles: ['UNIVERSITY_ADMIN'],
    })
    .expect(201);
  const ua = api(app, (await activatedUser(app, 'ua9@example.test')).token);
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
  const c1 = await makeClass(ua, sem, course, 'P9C1', 'l1p9@example.test', {
    prefix: 'p9sv',
    groups: [
      { name: 'Group A', company: 'Alpha Coffee', size: 5 },
      { name: 'Group B', company: 'Beta Bamboo', size: 5 },
    ],
  });
  const c2 = await makeClass(ua, sem, course, 'P9C2', 'l2p9@example.test', {
    prefix: 'p9cc',
    groups: [{ name: 'Group C', company: 'Gamma Ceramics', size: 5 }],
  });
  ids.c1 = c1.classId;
  ids.c2 = c2.classId;
  t.l1 = c1.lt;
  t.l2 = c2.lt;
  ids.coA = c1.teams.find((x) => x.name === 'Group A')!.companyId;
  ids.coB = c1.teams.find((x) => x.name === 'Group B')!.companyId;
  ids.coC = c2.teams.find((x) => x.name === 'Group C')!.companyId;
  for (const n of [1, 2, 3, 4, 5, 6, 7])
    t[`sv${n}`] = (await activatedUser(app, `p9sv${n}@student.example.test`)).token;
  for (const n of [1, 2])
    t[`cc${n}`] = (await activatedUser(app, `p9cc${n}@student.example.test`)).token;
  // Alpha (class 1) and Gamma (class 2) each list one product
  await activate(ids.coA, t.sv1, t.sv2);
  ids.PA = await listed(
    t.sv1,
    ids.coA,
    {
      sku: 'DRIP',
      name: { en: 'Drip Coffee' },
      categoryId: 'coffee',
      unit: 'box',
      currency: 'USD',
      retailPriceMinor: 1200,
      moq: 1,
      weightGrams: 500,
      allowedMarkets: ['US'],
    },
    50,
  );
  await activate(ids.coB, t.sv6, t.sv7);
  ids.PB = await listed(
    t.sv6,
    ids.coB,
    {
      sku: 'SECRET',
      name: { en: 'Bamboo Secret Tray' },
      categoryId: 'bamboo-rattan',
      unit: 'piece',
      currency: 'USD',
      retailPriceMinor: 4321,
      moq: 1,
      allowedMarkets: ['US'],
    },
    5,
  );
  const tl = t.l1;
  t.l1 = c2.lt; // activate() approves with t.l1
  await activate(ids.coC, t.cc1, t.cc2);
  ids.PC = await listed(
    t.cc1,
    ids.coC,
    {
      sku: 'BOWL',
      name: { en: 'Ceramic Bowl' },
      categoryId: 'tableware',
      unit: 'piece',
      currency: 'USD',
      retailPriceMinor: 900,
      moq: 1,
      weightGrams: 500,
      allowedMarkets: ['US'],
    },
    50,
  );
  t.l1 = tl;
  t.b1 = (await activatedUser(app, 'b1p9@buyer.example.test')).token;
  t.b2 = (await activatedUser(app, 'b2p9@buyer.example.test')).token;
}, 300_000);

afterAll(async () => {
  await app?.close();
});

const ADDRESS = {
  fullName: 'Jane Buyer',
  line1: '1 Market Street',
  city: 'San Francisco',
  postalCode: '94105',
  country: 'US',
  phone: '+1 415 555 0100',
  email: 'jane@example.test',
};
const day = 86_400_000;
const window = {
  startsAt: new Date(Date.now() - day).toISOString(),
  endsAt: new Date(Date.now() + 10 * day).toISOString(),
};
const voucher = (over: object = {}) => ({
  code: 'WELCOME10',
  type: 'PERCENT',
  percent: 10,
  usageLimit: 1,
  perBuyerLimit: 1,
  ...window,
  ...over,
});
const add = (token: string | undefined, productId: string | undefined, quantity: number) =>
  api(app, token).post('/cart/items', { productId, quantity }).expect(201);
const quote = async (token: string | undefined, vouchers = '') =>
  (await api(app, token).get(`/checkout/quote?country=US&vouchers=${vouchers}`).expect(200)).body;
const checkout = (token: string | undefined, voucherCodes: string[] = []) =>
  api(app, token)
    .post('/checkout', {
      address: ADDRESS,
      paymentMethod: 'SIMULATED_CARD',
      paymentCurrency: 'USD',
      voucherCodes,
    })
    .set('Idempotency-Key', key('chk'));
const pay = (token: string | undefined, id: string, outcome = 'SUCCESS') =>
  api(app, token).post(`/payments/${id}/simulate`, { outcome }).expect(201);
const usedCount = async (code: string) =>
  (await api(app, t.sv2).get(`/companies/${ids.coA}/vouchers`).expect(200)).body.find(
    (v: { code: string }) => v.code === code,
  ).usedCount;

describe('Vouchers', () => {
  it('only marketing roles create vouchers, for their own products', async () => {
    await api(app, t.sv3).post(`/companies/${ids.coA}/vouchers`, voucher()).expect(403); // CSO
    await api(app, t.sv6).post(`/companies/${ids.coA}/vouchers`, voucher()).expect(403); // other company
    await api(app, t.sv2)
      .post(`/companies/${ids.coA}/vouchers`, voucher({ productIds: [ids.PB] }))
      .expect(422);
    await api(app, t.sv2).post(`/companies/${ids.coA}/vouchers`, voucher()).expect(201); // CMO
    await api(app, t.sv2).post(`/companies/${ids.coA}/vouchers`, voucher()).expect(409);
    await api(app, t.sv1)
      .post(
        `/companies/${ids.coA}/vouchers`,
        voucher({
          code: 'BIGORDER',
          type: 'FIXED',
          percent: undefined,
          amountMinor: 500,
          minOrderMinor: 100_000,
          usageLimit: 50,
        }),
      )
      .expect(201);
  });

  it('the server computes the discount and explains refused codes', async () => {
    await add(t.b1, ids.PA, 2);
    const plain = await quote(t.b1);
    const q = await quote(t.b1, 'WELCOME10,BIGORDER,NOSUCH');
    expect(q.sellers[0]).toMatchObject({
      subtotalMinor: 2400,
      discountMinor: 240,
      voucher: { code: 'WELCOME10' },
    });
    expect(q.totalMinor).toBe(plain.totalMinor - 240);
    expect(q.voucherIssues).toEqual(
      expect.arrayContaining([
        { code: 'BIGORDER', reason: 'MIN_ORDER' },
        { code: 'NOSUCH', reason: 'NOT_FOUND' },
      ]),
    );
    await checkout(t.b1, ['NOSUCH']).expect(422); // never silently charges the full price
  });

  it('counts the use at checkout, refuses it afterwards and returns it on cancellation', async () => {
    const a = (await checkout(t.b1, ['WELCOME10']).expect(201)).body;
    const o = a.orders[0];
    expect(o).toMatchObject({ discountMinor: 240, voucher: { code: 'WELCOME10' } });
    expect(o.settlement).toMatchObject({
      grossSubtotalMinor: 2400,
      discountMinor: 240,
      subtotalMinor: 2160,
      platformFeeMinor: 108,
    });
    expect(a.payment.amountMinor).toBe(o.totalMinor);
    expect(await usedCount('WELCOME10')).toBe(1);
    await add(t.b2, ids.PA, 1);
    expect((await quote(t.b2, 'WELCOME10')).voucherIssues).toEqual([
      { code: 'WELCOME10', reason: 'USED_UP' },
    ]);
    await api(app, t.b1).post(`/checkouts/${a.groupId}/cancel`).expect(201);
    expect(await usedCount('WELCOME10')).toBe(0);
  });

  it('returns the use when the payment fails', async () => {
    const r = (await checkout(t.b2, ['WELCOME10']).expect(201)).body;
    expect(await usedCount('WELCOME10')).toBe(1);
    await pay(t.b2, r.payment.id, 'FAILURE');
    expect(await usedCount('WELCOME10')).toBe(0);
  });

  it('two buyers racing for the last use: exactly one gets it and no stock stays blocked', async () => {
    const stock = async () =>
      (await api(app, t.sv1).get(`/products/${ids.PA}`).expect(200)).body.product.stockAvailable;
    const before = await stock();
    await add(t.b1, ids.PA, 1);
    await add(t.b2, ids.PA, 1);
    const res = await Promise.all([checkout(t.b1, ['WELCOME10']), checkout(t.b2, ['WELCOME10'])]);
    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
    expect([409, 422]).toContain(res.find((r) => r.status !== 201)!.status);
    expect(await usedCount('WELCOME10')).toBe(1);
    expect(await stock()).toBe(before - 1);
    const winner = res[0]!.status === 201 ? t.b1 : t.b2;
    await api(app, winner)
      .post(`/checkouts/${res.find((r) => r.status === 201)!.body.groupId}/cancel`)
      .expect(201);
    expect(await stock()).toBe(before);
    for (const b of [t.b1, t.b2]) await api(app, b).delete(`/cart/items/${ids.PA}/DRIP`);
  });
});

describe('Sponsored products with a virtual budget', () => {
  const ad = (over: object = {}) => ({
    name: 'Launch',
    productIds: [ids.PA],
    keywords: ['arabica'],
    markets: [],
    bidMinor: 50,
    budgetMinor: 600,
    ...window,
    ...over,
  });

  it('campaigns stay within the budget the lecturer allocated', async () => {
    await api(app, t.sv2).post(`/companies/${ids.coA}/ad-campaigns`, ad()).expect(409); // nothing allocated yet
    await api(app, t.l1)
      .put(`/classes/${ids.c1}/simulation`, {
        initialCapitalMinor: 1_000_000,
        adBudgetMinor: 1000,
        leaderboardVisible: true,
      })
      .expect(200);
    await api(app, t.sv3).post(`/companies/${ids.coA}/ad-campaigns`, ad()).expect(403);
    await api(app, t.sv2)
      .post(`/companies/${ids.coA}/ad-campaigns`, ad({ productIds: [ids.PB] }))
      .expect(422);
    ids.ad = (
      await api(app, t.sv2).post(`/companies/${ids.coA}/ad-campaigns`, ad()).expect(201)
    ).body.id;
    const over = await api(app, t.sv2)
      .post(`/companies/${ids.coA}/ad-campaigns`, ad({ budgetMinor: 500 }))
      .expect(409);
    expect(over.body.error.details).toEqual({ availableMinor: 400 });
  });

  it('shows labelled ads to relevant viewers, never to the own company', async () => {
    const serve = async (token: string | undefined, q: string) =>
      (await api(app, token).get(`/public/sponsored?q=${q}`).expect(200)).body.items;
    const [item] = await serve(t.b1, 'arabica');
    expect(item).toMatchObject({ sponsored: true, product: { id: ids.PA } });
    expect(JSON.stringify(item)).not.toContain('bidMinor');
    ids.token = item.token;
    expect(await serve(t.sv1, 'arabica')).toEqual([]);
    expect(await serve(t.b1, 'ceramic')).toEqual([]);
  });

  it('charges one click per viewer and day and credits the purchase to the ad', async () => {
    await api(app, t.b2).post(`/public/sponsored/${ids.token}/click`).expect(404);
    await api(app, t.b1).post(`/public/sponsored/${ids.token}/click`).expect(201);
    await api(app, t.b1).post(`/public/sponsored/${ids.token}/click`).expect(201);
    await add(t.b1, ids.PA, 2);
    const r = (await checkout(t.b1, ['WELCOME10']).expect(201)).body;
    ids.paidOrder = r.orders[0].id;
    await pay(t.b1, r.payment.id);
    const a = (await api(app, t.sv2).get(`/companies/${ids.coA}/ad-campaigns`).expect(200)).body;
    expect(a.items[0].metrics).toMatchObject({
      impressions: 1,
      clicks: 1,
      spentMinor: 50,
      conversions: 1,
      attributedRevenueMinor: 2160,
      ctrPct: 100,
      roas: 43.2,
    });
    expect(a.budget).toMatchObject({
      allocatedMinor: 1000,
      committedMinor: 600,
      availableMinor: 400,
    });
  });

  it('stops when the budget is used and frees unspent money when ended', async () => {
    await api(app, t.sv2).put(`/ad-campaigns/${ids.ad}/status`, { status: 'ENDED' }).expect(200);
    await api(app, t.sv2).put(`/ad-campaigns/${ids.ad}/status`, { status: 'ACTIVE' }).expect(409);
    await api(app, t.sv2)
      .post(
        `/companies/${ids.coA}/ad-campaigns`,
        ad({ name: 'One click', bidMinor: 100, budgetMinor: 100 }),
      )
      .expect(201);
    const serve = async () =>
      (await api(app, t.b2).get('/public/sponsored?q=arabica').expect(200)).body.items;
    const [i] = await serve();
    await api(app, t.b2).post(`/public/sponsored/${i.token}/click`).expect(201);
    expect(await serve()).toEqual([]);
    const a = (await api(app, t.sv2).get(`/companies/${ids.coA}/ad-campaigns`).expect(200)).body;
    expect(a.budget.committedMinor).toBe(150);
  });
});

describe('CRM pipeline', () => {
  const board = async (token = t.sv3) =>
    (await api(app, token).get(`/companies/${ids.coA}/crm`).expect(200)).body;
  const lead = async () =>
    (await board()).leads.find((l: { rfqId: string }) => l.rfqId === ids.rfq);

  it('an RFQ enters the funnel and follows the real quotation to WON', async () => {
    ids.rfq = (
      await api(app, t.b2)
        .post('/rfqs', {
          productName: 'Drip coffee private label',
          categoryId: 'coffee',
          quantity: 500,
          unit: 'box',
          specifications: 'Robusta, 10 bags per box, private label.',
          destinationCountry: 'US',
          targetPrice: { amountMinor: 900, currency: 'USD' },
        })
        .expect(201)
    ).body.rfq.id;
    expect(await lead()).toMatchObject({ stage: 'LEAD', source: 'RFQ', valueUsdMinor: 450_000 });
    const id = (await lead()).id;
    await api(app, t.sv3).post(`/leads/${id}/stage`, { stage: 'WON' }).expect(409); // cannot be won by hand
    await api(app, t.sv3).post(`/leads/${id}/stage`, { stage: 'QUALIFIED' }).expect(201);
    await api(app, t.sv3)
      .put(`/rfqs/${ids.rfq}/quotations/${ids.coA}`, {
        currency: 'USD',
        items: [{ description: 'Drip coffee', quantity: 500, unit: 'box', unitPriceMinor: 1000 }],
        incoterm: 'FOB',
        namedPlace: 'HCMC',
        validUntil: new Date(Date.now() + 20 * day).toISOString().slice(0, 10),
        paymentTerms: 'TT_30_70',
        leadTimeDays: 30,
      })
      .expect(200);
    const q = `${ids.rfq}-${ids.coA}`;
    await api(app, t.sv3).post(`/quotations/${q}/send`).expect(201);
    expect(await lead()).toMatchObject({ stage: 'QUOTATION', valueUsdMinor: 500_000 });
    await api(app, t.b2)
      .post(`/quotations/${q}/counter`, { message: 'Can you do 9.50?' })
      .expect(201);
    expect((await lead()).stage).toBe('NEGOTIATION');
    const res = await api(app, t.b2).post(`/quotations/${q}/accept`, { version: 1 }).expect(201);
    const won = await lead();
    expect(won.stage).toBe('WON');
    expect(won.stageHistory.map((h: { stage: string }) => h.stage)).toEqual([
      'LEAD',
      'QUALIFIED',
      'QUOTATION',
      'NEGOTIATION',
      'WON',
    ]);
    await pay(t.b2, res.body.payment.id);
    const s = (await board()).summary;
    expect(s).toMatchObject({
      total: 1,
      winRatePct: 100,
      wonValueUsdMinor: 500_000,
      forecastUsdMinor: 0,
    });
  });

  it('customer data is limited to sales roles and teaching staff', async () => {
    await api(app, t.sv4).get(`/companies/${ids.coA}/crm`).expect(403); // COO
    await api(app, t.sv5).get(`/companies/${ids.coA}/crm`).expect(403); // CFO
    await api(app, t.sv6).get(`/companies/${ids.coA}/crm`).expect(403); // other company
    await api(app, t.l2).get(`/companies/${ids.coA}/crm`).expect(403); // other class
    expect((await board(t.l1)).canManage).toBe(false);
    const c = (await api(app, t.sv3).get(`/companies/${ids.coA}/crm/customers`).expect(200)).body;
    expect(
      c.map((x: { type: string; revenueUsdMinor: number }) => [x.type, x.revenueUsdMinor]),
    ).toEqual([
      ['B2B', 500_000],
      ['B2C', 2160],
    ]);
    expect(JSON.stringify(c)).not.toMatch(/@|buyerUid/);
  });

  it('manual leads: assignment, follow-up, loss reason and forecast', async () => {
    const bad = {
      name: 'Trade fair contact',
      type: 'DISTRIBUTOR',
      valueUsdMinor: 200_000,
      assigneeUid: 'nobody',
    };
    await api(app, t.sv3).post(`/companies/${ids.coA}/crm/leads`, bad).expect(422);
    const l = (
      await api(app, t.sv3)
        .post(`/companies/${ids.coA}/crm/leads`, { ...bad, assigneeUid: undefined })
        .expect(201)
    ).body;
    const p = (
      await api(app, t.sv3).patch(`/leads/${l.id}`, { nextFollowUpAt: '2026-01-01' }).expect(200)
    ).body;
    expect(p.lead).toMatchObject({ valueUsdMinor: 200_000, nextFollowUpAt: '2026-01-01' });
    await api(app, t.sv2)
      .post(`/leads/${l.id}/activities`, { type: 'CALL', text: 'Asked for a catalogue' })
      .expect(201);
    const b = await board();
    expect(b.overdue).toBe(1);
    expect(b.summary.forecastUsdMinor).toBe(20_000); // 10% of 2 000 USD
    await api(app, t.sv3).post(`/leads/${l.id}/stage`, { stage: 'LOST' }).expect(422);
    await api(app, t.sv3)
      .post(`/leads/${l.id}/stage`, { stage: 'LOST', reason: 'No budget' })
      .expect(201);
    await api(app, t.sv6).get(`/leads/${l.id}`).expect(403);
    expect((await board()).summary.lost).toBe(1);
  });
});

describe('Seller dashboard by role', () => {
  const dash = async (token: string | undefined) =>
    (await api(app, token).get(`/companies/${ids.coA}/dashboard`).expect(200)).body;

  it('shows profit only to finance roles and sections only to the matching role', async () => {
    await api(app, t.sv1).put(`/products/${ids.PA}/cost`, { costPriceMinor: 500 }).expect(200);
    const ceo = await dash(t.sv1);
    expect(ceo.sales).toMatchObject({ revenue30: 502_160, orders30: 2, needAction: 2 });
    expect(ceo.sales.markets).toEqual([{ country: 'US', revenue: 502_160, sharePct: 100 }]);
    expect(ceo.sales.months).toHaveLength(6);
    expect(ceo.sales.months.at(-1).revenue).toBe(502_160);
    // 2 boxes at 5.00 recorded cost + B2B line estimated at 60%
    expect(ceo.finance).toMatchObject({
      cogs30: 301_000,
      grossProfit30: 201_160,
      estimatedCostLines: 1,
    });
    const cso = await dash(t.sv3);
    expect(cso.finance).toBeNull();
    expect(cso.inventory).toBeNull();
    expect(cso.crm).toMatchObject({ open: 0 });
    expect(JSON.stringify(cso)).not.toMatch(/cogs|grossProfit/);
    const coo = await dash(t.sv4);
    expect(coo.inventory).not.toBeNull();
    expect(coo.crm).toBeNull();
    expect((await dash(t.sv2)).marketing).toMatchObject({ clicks: 2, spentMinor: 150 });
    expect((await dash(t.l1)).finance).not.toBeNull();
    await api(app, t.sv6).get(`/companies/${ids.coA}/dashboard`).expect(403);
    await api(app, t.l2).get(`/companies/${ids.coA}/dashboard`).expect(403);
  });

  it('refunds lower revenue and cost together; ad spend lowers the class profit ranking', async () => {
    const o = (await api(app, t.b1).get(`/orders/${ids.paidOrder}`).expect(200)).body.order;
    await api(app, t.sv1)
      .post(`/orders/${ids.paidOrder}/refunds`, {
        amountMinor: o.totalMinor,
        reason: 'Damaged goods',
      })
      .set('Idempotency-Key', key('rf'))
      .expect(201);
    const ceo = await dash(t.sv1);
    expect(ceo.sales.revenue30).toBe(500_000);
    expect(ceo.finance.cogs30).toBe(300_000);
    const lb = (await api(app, t.l1).get(`/classes/${ids.c1}/leaderboard`).expect(200)).body;
    const row = lb.rows.find((r: { companyId: string }) => r.companyId === ids.coA);
    // 5 000 − 3 000 cost − 5% fee − 1.50 ads
    expect(row.metrics).toMatchObject({
      revenueUsdMinor: 500_000,
      profitUsdMinor: 200_000 - 25_000 - 150,
      adSpendUsdMinor: 150,
    });
  });
});

describe('Platform administration', () => {
  it('keeps simulated and real GMV apart and is limited to platform staff', async () => {
    for (const x of [t.sv1, t.l1, t.b1]) await api(app, x).get('/admin/dashboard').expect(403);
    const d = (await api(app, t.sa).get('/admin/dashboard').expect(200)).body;
    expect(d).toMatchObject({
      universities: 1,
      classes: 2,
      lecturerSeats: 2,
      studentSeats: 15,
      companies: { simulated: 3, verified: 0 },
      products: { listed: 3 },
    });
    expect(d.gmv).toMatchObject({
      simulatedMinor: 500_000,
      simulatedOrders: 1,
      realMinor: 0,
      realOrders: 0,
    });
    expect(d.markets).toBeGreaterThan(5);
  });

  it('product reports reach the class lecturer and can suspend the product', async () => {
    await api(app, t.b1)
      .post(`/public/products/${ids.PB}/report`, { reason: 'Looks like a copied brand' })
      .expect(201);
    await api(app, t.b1)
      .post(`/public/products/${ids.PB}/report`, { reason: 'Looks like a copied brand' })
      .expect(409);
    await api(app, t.l2).get(`/classes/${ids.c1}/reports`).expect(403);
    await api(app, t.l1).get('/admin/reports').expect(403);
    const [r] = (await api(app, t.l1).get(`/classes/${ids.c1}/reports`).expect(200)).body;
    expect(r).toMatchObject({ type: 'PRODUCT', productId: ids.PB });
    expect(r.reporterUid).toBeUndefined();
    const body = { action: 'SUSPEND_PRODUCT', note: 'Trademark check needed' };
    await api(app, t.l2).post(`/reports/${r.id}/resolve`, body).expect(404);
    await api(app, t.sv6).post(`/reports/${r.id}/resolve`, body).expect(404);
    await api(app, t.l1)
      .post(`/reports/${r.id}/resolve`, { ...body, action: 'REMOVE_MESSAGE' })
      .expect(422);
    await api(app, t.l1).post(`/reports/${r.id}/resolve`, body).expect(201);
    await api(app, t.l1).post(`/reports/${r.id}/resolve`, body).expect(409);
    await api(app, t.b1).get(`/public/products/${ids.PB}`).expect(404);
    expect(
      (await api(app, t.sa).get('/admin/products?status=SUSPENDED').expect(200)).body.map(
        (x: { id: string }) => x.id,
      ),
    ).toEqual([ids.PB]);
  });

  it('moderators remove reported messages but keep the original as evidence', async () => {
    const c = (
      await api(app, t.b1)
        .post('/conversations', { companyId: ids.coA, message: 'Buy followers at my shop' })
        .expect(201)
    ).body;
    await api(app, t.sv3)
      .post(`/conversations/${c.conversation.id}/messages/${c.messages[0].id}/report`, {
        reason: 'spam',
      })
      .expect(201);
    const [r] = (await api(app, t.sa).get('/admin/reports').expect(200)).body;
    expect(r).toMatchObject({ type: 'MESSAGE', text: 'Buy followers at my shop' });
    await api(app, t.sa)
      .post(`/reports/${r.id}/resolve`, { action: 'REMOVE_MESSAGE', note: 'Spam' })
      .expect(201);
    const thread = (await api(app, t.sv3).get(`/conversations/${c.conversation.id}`).expect(200))
      .body;
    expect(thread.messages[0].text).toBe('[removed by a moderator]');
    const [done] = (await api(app, t.sa).get('/admin/reports?status=RESOLVED').expect(200)).body;
    expect(done.originalText).toBe('Buy followers at my shop');
  });

  it('suspending a company hides its products and store; reinstating restores them', async () => {
    const body = { status: 'SUSPENDED', reason: 'Policy violation' };
    await api(app, t.l1).post(`/admin/companies/${ids.coA}/status`, body).expect(403);
    expect(
      (await api(app, t.sa).post(`/admin/companies/${ids.coA}/status`, body).expect(201)).body
        .products,
    ).toBe(1);
    await api(app, t.b1).get(`/public/products/${ids.PA}`).expect(404);
    await api(app, t.sv2)
      .post(`/companies/${ids.coA}/ad-campaigns`, {
        name: 'x1',
        productIds: [ids.PA],
        bidMinor: 10,
        budgetMinor: 100,
        ...window,
      })
      .expect(409);
    await api(app, t.sa).post(`/admin/companies/${ids.coA}/status`, body).expect(409);
    await api(app, t.sa)
      .post(`/admin/companies/${ids.coA}/status`, { status: 'ACTIVE', reason: 'Resolved' })
      .expect(201);
    await api(app, t.b1).get(`/public/products/${ids.PA}`).expect(200);
  });
});
