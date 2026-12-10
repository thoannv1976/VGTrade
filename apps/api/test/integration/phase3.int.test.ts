/**
 * Phase 3 acceptance tests: catalogue, products (T06), approval & visibility (T07),
 * inventory with lots/FEFO, idempotency and no overselling (T09 at inventory level).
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
const key = () => `test-key-${Date.now()}-${++seq}`;

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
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

const COFFEE = {
  sku: 'VGC-DRIP-001',
  name: { en: 'Vietnamese Premium Drip Coffee', vi: 'Cà phê túi lọc cao cấp' },
  description: { en: 'Single-origin Robusta & Arabica blend in drip bags, roasted in Lam Dong.' },
  brand: 'VGC',
  categoryId: 'coffee',
  unit: 'box',
  currency: 'USD',
  retailPriceMinor: 1200,
  wholesaleTiers: [
    { minQty: 1000, unitPriceMinor: 550 },
    { minQty: 100, unitPriceMinor: 800 },
    { minQty: 500, unitPriceMinor: 650 },
  ],
  moq: 100,
  samplePriceMinor: 500,
  hsCode: '0901.21',
  weightGrams: 250,
  allowedMarkets: ['JP', 'SG'],
  incoterms: ['FOB', 'CIF'],
  variants: [
    { sku: 'VGC-DRIP-001-10', options: { pack: '10 bags' } },
    { sku: 'VGC-DRIP-001-20', options: { pack: '20 bags' }, retailPriceMinor: 2200 },
  ],
};

async function student(n: number) {
  const r = await activatedUser(app, `p3sv${n}@student.example.test`);
  t[`sv${n}`] = r.token;
  return r;
}

beforeAll(async () => {
  await resetEmulators();
  app = await createApp();
  t.sa = (await makeSuperAdmin(app, 'sa3@example.test')).token;
  const sa = api(app, t.sa);
  ids.boot = JSON.stringify((await sa.post('/admin/catalog/bootstrap').expect(201)).body);
  await sa
    .post('/universities', { name: 'University A', shortName: 'UA', slug: 'uni-a' })
    .expect(201);
  await sa
    .post('/memberships', {
      email: 'ua3@example.test',
      scopeType: 'UNIVERSITY',
      scopeId: 'uni-a',
      roles: ['UNIVERSITY_ADMIN'],
    })
    .expect(201);
  const ua = api(app, (await activatedUser(app, 'ua3@example.test')).token);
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
        code: 'P3C1',
        name: 'Class 1',
        semesterId: sem,
        courseId: course,
      })
      .expect(201)
  ).body.id;
  ids.c2 = (
    await ua
      .post('/universities/uni-a/classes', {
        code: 'P3C2',
        name: 'Class 2',
        semesterId: sem,
        courseId: course,
      })
      .expect(201)
  ).body.id;
  for (const [k, c] of [
    ['l1', ids.c1],
    ['l2', ids.c2],
  ] as const) {
    await ua
      .post('/memberships', {
        email: `${k}p3@example.test`,
        scopeType: 'CLASS',
        scopeId: c,
        roles: ['LECTURER'],
      })
      .expect(201);
    t[k] = (await activatedUser(app, `${k}p3@example.test`)).token;
  }
  const roles = ['CEO', 'CMO', 'CSO', 'COO', 'CFO'];
  const rows = Array.from({ length: 10 }, (_, i) => [
    `P3SV${i + 1}`,
    `Student ${i + 1}`,
    `p3sv${i + 1}@student.example.test`,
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
  for (const n of [1, 2, 3, 4, 5, 6]) await student(n);
  const teams = (await api(app, t.l1).get(`/classes/${ids.c1}/teams`).expect(200)).body as {
    name: string;
    companyId: string;
    storeSlug: string;
  }[];
  ids.coA = teams.find((x) => x.name === 'Group A')!.companyId;
  ids.slugA = teams.find((x) => x.name === 'Group A')!.storeSlug;
  ids.coB = teams.find((x) => x.name === 'Group B')!.companyId;
  // make company A active
  await api(app, t.sv1)
    .patch(`/companies/${ids.coA}`, {
      industry: 'agri-coffee-tea',
      mainProducts: 'Coffee',
      targetMarkets: ['JP'],
    })
    .expect(200);
  await api(app, t.sv2).put(`/companies/${ids.coA}/plan`, PLAN).expect(200);
  await api(app, t.sv1).post(`/companies/${ids.coA}/plan/submit`).expect(201);
  await api(app, t.l1).post(`/companies/${ids.coA}/plan/approve`, {}).expect(201);
  await api(app, t.sv1).post(`/companies/${ids.coA}/store/publish`).expect(201);
}, 240_000);

afterAll(async () => {
  await app?.close();
});

describe('catalogue (AD10, AD12)', () => {
  it('bootstraps default categories and markets once, platform admins only', async () => {
    expect(JSON.parse(ids.boot!)).toMatchObject({ markets: 16 });
    expect((await api(app, t.sa).post('/admin/catalog/bootstrap').expect(201)).body).toEqual({
      categories: 0,
      markets: 0,
    });
    await api(app, t.l1).post('/admin/catalog/bootstrap').expect(403);
    const cats = await api(app, t.sv1).get('/categories').expect(200);
    const coffee = cats.body.find((c: { id: string }) => c.id === 'coffee');
    expect(coffee).toMatchObject({
      parentId: 'agri-coffee-tea',
      path: ['agri-coffee-tea'],
      requiresLot: true,
    });
    await api(app, t.sv1)
      .post('/categories', { slug: 'x-cat', name: { en: 'X' } })
      .expect(403);
  });

  it('sub-categories inherit lot/restriction flags', async () => {
    const res = await api(app, t.sa)
      .post('/categories', {
        slug: 'serums',
        name: { en: 'Serums', vi: 'Serum' },
        parentId: 'skincare',
      })
      .expect(201);
    expect(res.body).toMatchObject({
      path: ['cosmetics', 'skincare'],
      requiresLot: true,
      restricted: true,
    });
  });
});

describe('products (T06) and the position matrix', () => {
  it('COO creates a product with tiers and variants; stored exactly', async () => {
    await api(app, t.sv2).post(`/companies/${ids.coA}/products`, COFFEE).expect(403); // CMO cannot create
    const res = await api(app, t.sv4).post(`/companies/${ids.coA}/products`, COFFEE).expect(201);
    ids.p1 = res.body.id;
    expect(res.body).toMatchObject({
      status: 'DRAFT',
      sku: 'VGC-DRIP-001',
      companyId: ids.coA,
      categoryPath: ['agri-coffee-tea', 'coffee'],
      requiresLot: true,
      retailPriceMinor: 1200,
      moq: 100,
      stockAvailable: 0,
      simulated: true,
    });
    expect(res.body.wholesaleTiers.map((x: { minQty: number }) => x.minQty)).toEqual([
      100, 500, 1000,
    ]);
    expect(res.body.keywords).toEqual(
      expect.arrayContaining(['coffee', 'vietnamese', 'vgc-drip-001']),
    );
  });

  it('rejects duplicate SKUs and inconsistent tiers', async () => {
    await api(app, t.sv4).post(`/companies/${ids.coA}/products`, COFFEE).expect(409);
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/products`, {
        ...COFFEE,
        sku: 'OTHER-1',
        variants: [{ sku: 'VGC-DRIP-001-10', options: { a: 'b' } }],
      })
      .expect(409);
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/products`, {
        ...COFFEE,
        sku: 'OTHER-2',
        variants: [],
        wholesaleTiers: [
          { minQty: 10, unitPriceMinor: 500 },
          { minQty: 100, unitPriceMinor: 900 },
        ],
      })
      .expect(422);
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/products`, {
        ...COFFEE,
        sku: 'OTHER-3',
        variants: [],
        retailPriceMinor: 12.5,
      })
      .expect(422);
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/products`, {
        ...COFFEE,
        sku: 'OTHER-4',
        variants: [],
        categoryId: 'nope',
      })
      .expect(422);
  });

  it('cost price is internal: CFO/CSO see it, CMO/COO do not', async () => {
    await api(app, t.sv2).put(`/products/${ids.p1}/cost`, { costPriceMinor: 300 }).expect(403);
    await api(app, t.sv5)
      .put(`/products/${ids.p1}/cost`, {
        costPriceMinor: 300,
        variantCosts: { 'VGC-DRIP-001-20': 560 },
      })
      .expect(200);
    expect(
      (await api(app, t.sv5).get(`/products/${ids.p1}`).expect(200)).body.cost.costPriceMinor,
    ).toBe(300);
    expect(
      (await api(app, t.sv3).get(`/products/${ids.p1}`).expect(200)).body.cost.costPriceMinor,
    ).toBe(300);
    expect(
      (await api(app, t.sv2).get(`/products/${ids.p1}`).expect(200)).body.cost,
    ).toBeUndefined();
    expect(
      (await api(app, t.sv4).get(`/products/${ids.p1}`).expect(200)).body.cost,
    ).toBeUndefined();
  });

  it('prices need pricing.manage, content needs products.update', async () => {
    await api(app, t.sv4).patch(`/products/${ids.p1}`, { retailPriceMinor: 1300 }).expect(403); // COO
    await api(app, t.sv3).patch(`/products/${ids.p1}`, { retailPriceMinor: 1300 }).expect(200); // CSO
    await api(app, t.sv3)
      .patch(`/products/${ids.p1}`, { name: { en: 'Hacked' } })
      .expect(403);
  });

  it('another company cannot read or change the product', async () => {
    await api(app, t.sv6).get(`/products/${ids.p1}`).expect(403);
    await api(app, t.sv6).patch(`/products/${ids.p1}`, { retailPriceMinor: 1 }).expect(403);
    await api(app, t.sv6).get(`/companies/${ids.coA}/products`).expect(403);
  });

  it('images are validated and only change in draft', async () => {
    await api(app, t.sv4).post(`/products/${ids.p1}/images`, { contentBase64: PNG }).expect(201);
    await api(app, t.sv4)
      .post(`/products/${ids.p1}/images`, {
        contentBase64: Buffer.from('GIF89a…').toString('base64'),
      })
      .expect(422);
  });
});

describe('approval workflow and visibility (T07)', () => {
  it('cannot submit an incomplete product; content is locked after submission', async () => {
    const short = await api(app, t.sv4)
      .post(`/companies/${ids.coA}/products`, {
        ...COFFEE,
        sku: 'SHORT-1',
        variants: [],
        description: { en: 'Too short' },
      })
      .expect(201);
    const r = await api(app, t.sv4).post(`/products/${short.body.id}/submit`).expect(422);
    expect(r.body.error.details.missing[0]).toMatch(/description/);
    await api(app, t.sv2).post(`/products/${ids.p1}/submit`).expect(403); // CMO: no products.submit
    await api(app, t.sv1).post(`/products/${ids.p1}/submit`).expect(201);
    await api(app, t.sv4)
      .patch(`/products/${ids.p1}`, { name: { en: 'Changed' } })
      .expect(409);
  });

  it('T07: a product is not listed until approved and published', async () => {
    let store = await api(app, t.sv6).get(`/public/stores/${ids.slugA}`).expect(200);
    expect(store.body.products).toEqual([]);
    const queue = await api(app, t.l1).get(`/classes/${ids.c1}/products`).expect(200);
    expect(queue.body.map((x: { id: string }) => x.id)).toContain(ids.p1);
    await api(app, t.l2).get(`/classes/${ids.c1}/products`).expect(403);
    await api(app, t.l2).post(`/products/${ids.p1}/approve`, {}).expect(403);
    await api(app, t.sv1).post(`/products/${ids.p1}/approve`, {}).expect(403);
    await api(app, t.l1).post(`/products/${ids.p1}/review`).expect(201);
    await api(app, t.l1).post(`/products/${ids.p1}/approve`, { comment: 'OK' }).expect(201);
    store = await api(app, t.sv6).get(`/public/stores/${ids.slugA}`).expect(200);
    expect(store.body.products).toEqual([]);
    await api(app, t.sv2).post(`/products/${ids.p1}/publish`).expect(403);
    const pub = await api(app, t.sv4).post(`/products/${ids.p1}/publish`).expect(201);
    expect(pub.body.status).toBe('OUT_OF_STOCK'); // no stock yet
    store = await api(app, t.sv6).get(`/public/stores/${ids.slugA}`).expect(200);
    expect(store.body.products[0]).toMatchObject({
      id: ids.p1,
      minPriceMinor: 550,
      maxPriceMinor: 1300,
      status: 'OUT_OF_STOCK',
    });
    expect(JSON.stringify(store.body)).not.toMatch(/costPriceMinor/);
  });

  it('a company whose plan is not approved cannot sell', async () => {
    const b = await api(app, t.sv6)
      .post(`/companies/${ids.coB}/products`, {
        ...COFFEE,
        sku: 'BB-1',
        variants: [],
        categoryId: 'bamboo-rattan',
        allowedMarkets: ['DE'],
      })
      .expect(201);
    await api(app, t.sv6).post(`/products/${b.body.id}/submit`).expect(201);
    await api(app, t.l1).post(`/products/${b.body.id}/approve`, {}).expect(201);
    const r = await api(app, t.sv6).post(`/products/${b.body.id}/publish`).expect(409);
    expect(r.body.error.message).toMatch(/company must be active/);
  });
});

describe('inventory: lots, FEFO, idempotency, no overselling', () => {
  const wh = () => `${ids.coA}-main`;

  it('requires lot and expiry for food categories and an idempotency key', async () => {
    await api(app, t.sv4).get(`/companies/${ids.coA}/warehouses`).expect(200);
    const base = { type: 'RECEIPT', warehouseId: wh(), sku: 'VGC-DRIP-001', quantity: 100 };
    await api(app, t.sv4).post(`/companies/${ids.coA}/inventory/transactions`, base).expect(422); // no key
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, base)
      .set('Idempotency-Key', key())
      .expect(422); // no lot
    await api(app, t.sv2)
      .post(`/companies/${ids.coA}/inventory/transactions`, {
        ...base,
        lotNumber: 'L1',
        expiryDate: '2027-02-01',
      })
      .set('Idempotency-Key', key())
      .expect(403); // CMO
  });

  it('receipts are idempotent and update product availability/status', async () => {
    const k = key();
    const body = {
      type: 'RECEIPT',
      warehouseId: wh(),
      sku: 'VGC-DRIP-001',
      quantity: 100,
      lotNumber: 'LOT-A',
      mfgDate: '2026-11-01',
      expiryDate: '2027-02-01',
    };
    const first = await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, body)
      .set('Idempotency-Key', k)
      .expect(201);
    const again = await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, body)
      .set('Idempotency-Key', k)
      .expect(201);
    expect(again.body.replayed).toBe(true);
    expect(again.body.transaction.id).toBe(first.body.transaction.id);
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, { ...body, quantity: 5 })
      .set('Idempotency-Key', k)
      .expect(409);
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, {
        ...body,
        quantity: 50,
        lotNumber: 'LOT-B',
        expiryDate: '2027-03-01',
      })
      .set('Idempotency-Key', key())
      .expect(201);
    const p = await api(app, t.sv4).get(`/products/${ids.p1}`).expect(200);
    expect(p.body.product).toMatchObject({ stockAvailable: 150, status: 'PUBLISHED' });
  });

  it('issues consume lots first-expired-first-out and never go negative', async () => {
    const res = await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, {
        type: 'ISSUE',
        warehouseId: wh(),
        sku: 'VGC-DRIP-001',
        quantity: 120,
        reason: 'Export order',
      })
      .set('Idempotency-Key', key())
      .expect(201);
    expect(res.body.transaction.consumedLots).toEqual([
      { lot: 'LOT-A', qty: 100 },
      { lot: 'LOT-B', qty: 20 },
    ]);
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, {
        type: 'ISSUE',
        warehouseId: wh(),
        sku: 'VGC-DRIP-001',
        quantity: 31,
      })
      .set('Idempotency-Key', key())
      .expect(409);
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, {
        type: 'ADJUSTMENT',
        warehouseId: wh(),
        sku: 'VGC-DRIP-001',
        quantity: -31,
      })
      .set('Idempotency-Key', key())
      .expect(409);
  });

  it('T09: concurrent holds on the last units – exactly one succeeds; product goes out of stock and back', async () => {
    // 30 left
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/reservations`, {
        sku: 'VGC-DRIP-001',
        quantity: 20,
        reference: 'PO-1',
      })
      .set('Idempotency-Key', key())
      .expect(201);
    const results = await Promise.all(
      [1, 2].map((n) =>
        api(app, t.sv4)
          .post(`/companies/${ids.coA}/inventory/reservations`, {
            sku: 'VGC-DRIP-001',
            quantity: 10,
            reference: `RACE-${n}`,
          })
          .set('Idempotency-Key', key()),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = results.find((r) => r.status === 201)!.body.reservation.id as string;
    let p = await api(app, t.sv4).get(`/products/${ids.p1}`).expect(200);
    expect(p.body.product).toMatchObject({ stockAvailable: 0, status: 'OUT_OF_STOCK' });
    // reserved stock cannot be issued
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/inventory/transactions`, {
        type: 'ISSUE',
        warehouseId: wh(),
        sku: 'VGC-DRIP-001',
        quantity: 1,
      })
      .set('Idempotency-Key', key())
      .expect(409);
    await api(app, t.sv4)
      .delete(`/companies/${ids.coA}/inventory/reservations/${winner}`)
      .expect(200);
    await api(app, t.sv4)
      .delete(`/companies/${ids.coA}/inventory/reservations/${winner}`)
      .expect(409);
    p = await api(app, t.sv4).get(`/products/${ids.p1}`).expect(200);
    expect(p.body.product).toMatchObject({ stockAvailable: 10, status: 'PUBLISHED' });
  });

  it('overview shows lots, low-stock and expiry alerts; outsiders are refused', async () => {
    const res = await api(app, t.sv1).get(`/companies/${ids.coA}/inventory`).expect(200);
    const row = res.body.rows.find((r: { sku: string }) => r.sku === 'VGC-DRIP-001');
    expect(row).toMatchObject({ onHand: 30, reserved: 20, available: 10, lowStock: true });
    expect(
      row.lots.map((l: { lotNumber: string; qtyRemaining: number }) => [
        l.lotNumber,
        l.qtyRemaining,
      ]),
    ).toEqual([['LOT-B', 30]]);
    expect(res.body.alerts.map((a: { type: string }) => a.type)).toContain('LOW_STOCK');
    await api(app, t.sv6).get(`/companies/${ids.coA}/inventory`).expect(403);
    const txs = await api(app, t.sv1)
      .get(`/companies/${ids.coA}/inventory/transactions?sku=VGC-DRIP-001`)
      .expect(200);
    expect(txs.body.length).toBe(3);
  });
});

describe('CSV import/export, revise, suspend', () => {
  it('imports with a dry run, reports row errors, then creates valid rows', async () => {
    const header = [
      'SKU',
      'Name (EN)',
      'Description (EN)',
      'Category',
      'Unit',
      'Currency',
      'Retail price',
      'MOQ',
      'Wholesale tiers',
      'Markets',
      'Incoterms',
    ];
    const rows = [
      [
        'TEA-001',
        'Oolong tea',
        'High-mountain oolong tea from Lam Dong, hand rolled.',
        'tea',
        'pack',
        'USD',
        '9.50',
        '50',
        '100:7.50; 500:6.00',
        'JP; SG',
        'FOB',
      ],
      [
        'TEA-002',
        '=HYPERLINK("http://evil")',
        'Bad price row',
        'tea',
        'pack',
        'USD',
        '9.999',
        '50',
        '',
        'JP',
        '',
      ],
      [
        'TEA-003',
        'Mystery',
        'Unknown category row',
        'no-such-cat',
        'pack',
        'USD',
        '5',
        '10',
        '',
        'JP',
        '',
      ],
    ];
    const contentBase64 = csvBase64([header, ...rows]);
    const dry = await api(app, t.sv4)
      .post(`/companies/${ids.coA}/products/import`, {
        fileName: 'p.csv',
        contentBase64,
        dryRun: true,
      })
      .expect(201);
    expect(dry.body.summary).toEqual({ total: 3, valid: 1, created: 0, errors: 2 });
    expect(dry.body.results[1].errors.join(' ')).toMatch(/Retail price/);
    expect(dry.body.results[2].errors.join(' ')).toMatch(/category/);
    const real = await api(app, t.sv4)
      .post(`/companies/${ids.coA}/products/import`, {
        fileName: 'p.csv',
        contentBase64,
        dryRun: false,
      })
      .expect(201);
    expect(real.body.summary.created).toBe(1);
    const tea = await api(app, t.sv4)
      .get(`/products/${real.body.results[0].productId}`)
      .expect(200);
    expect(tea.body.product).toMatchObject({
      retailPriceMinor: 950,
      wholesaleTiers: [
        { minQty: 100, unitPriceMinor: 750 },
        { minQty: 500, unitPriceMinor: 600 },
      ],
    });
    await api(app, t.sv6)
      .post(`/companies/${ids.coA}/products/import`, {
        fileName: 'p.csv',
        contentBase64,
        dryRun: true,
      })
      .expect(403);
  });

  it('exports CSV with spreadsheet-formula protection', async () => {
    await api(app, t.sv4)
      .post(`/companies/${ids.coA}/products`, {
        ...COFFEE,
        sku: 'FORMULA-1',
        variants: [],
        name: { en: '=1+1 evil' },
      })
      .expect(201);
    const res = await api(app, t.sv1).get(`/companies/${ids.coA}/products/export.csv`).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text).toContain('VGC-DRIP-001');
    expect(res.text).toContain("'=1+1 evil");
    expect(res.text).not.toMatch(/,=1\+1/);
  });

  it('revising a listed product removes it from the store until approved again', async () => {
    await api(app, t.sv4).post(`/products/${ids.p1}/revise`).expect(201);
    const store = await api(app, t.sv6).get(`/public/stores/${ids.slugA}`).expect(200);
    expect(store.body.products).toEqual([]);
    await api(app, t.sv4)
      .patch(`/products/${ids.p1}`, {
        description: { en: 'Updated description: single-origin drip coffee, roasted weekly.' },
      })
      .expect(200);
    await api(app, t.sv1).post(`/products/${ids.p1}/submit`).expect(201);
    await api(app, t.l1).post(`/products/${ids.p1}/approve`, {}).expect(201);
    await api(app, t.sv4).post(`/products/${ids.p1}/publish`).expect(201);
  });

  it('lecturer suspends and reinstates; students cannot', async () => {
    await api(app, t.sv1).post(`/products/${ids.p1}/suspend`, {}).expect(403);
    await api(app, t.l1)
      .post(`/products/${ids.p1}/suspend`, { comment: 'Check HS code' })
      .expect(201);
    await api(app, t.sv4).post(`/products/${ids.p1}/publish`).expect(409);
    await api(app, t.l1).post(`/products/${ids.p1}/reinstate`).expect(201);
    await api(app, t.sv4).post(`/products/${ids.p1}/publish`).expect(201);
  });
});
