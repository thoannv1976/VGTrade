/**
 * Phase 4 acceptance tests: marketplace search & filters, product detail, suppliers,
 * multi-currency display, did-you-mean/suggest, search history, T07 at marketplace level.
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

async function listedProduct(
  ceo: string | undefined,
  companyId: string | undefined,
  body: Record<string, unknown>,
) {
  const res = await api(app, ceo)
    .post(`/companies/${companyId}/products`, { description: { en: DESC }, ...body })
    .expect(201);
  await api(app, ceo).post(`/products/${res.body.id}/submit`).expect(201);
  await api(app, t.l1).post(`/products/${res.body.id}/approve`, {}).expect(201);
  await api(app, ceo).post(`/products/${res.body.id}/publish`).expect(201);
  return res.body.id as string;
}

async function activate(
  companyId: string | undefined,
  ceo: string | undefined,
  cmo: string | undefined,
  industry: string,
) {
  await api(app, ceo)
    .patch(`/companies/${companyId}`, {
      industry,
      mainProducts: 'Export goods',
      targetMarkets: ['JP'],
    })
    .expect(200);
  await api(app, cmo).put(`/companies/${companyId}/plan`, PLAN).expect(200);
  await api(app, ceo).post(`/companies/${companyId}/plan/submit`).expect(201);
  await api(app, t.l1).post(`/companies/${companyId}/plan/approve`, {}).expect(201);
  await api(app, ceo).post(`/companies/${companyId}/store/publish`).expect(201);
}

const names = (items: { id: string }[]) =>
  items.map((i) => Object.entries(ids).find(([, v]) => v === i.id)?.[0] ?? i.id).sort();

beforeAll(async () => {
  await resetEmulators();
  app = await createApp();
  t.sa = (await makeSuperAdmin(app, 'sa4@example.test')).token;
  const sa = api(app, t.sa);
  await sa.post('/admin/catalog/bootstrap').expect(201);
  await sa
    .post('/universities', { name: 'University A', shortName: 'UA', slug: 'uni-a' })
    .expect(201);
  await sa
    .post('/memberships', {
      email: 'ua4@example.test',
      scopeType: 'UNIVERSITY',
      scopeId: 'uni-a',
      roles: ['UNIVERSITY_ADMIN'],
    })
    .expect(201);
  const ua = api(app, (await activatedUser(app, 'ua4@example.test')).token);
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
        code: 'P4C1',
        name: 'Class 1',
        semesterId: sem,
        courseId: course,
      })
      .expect(201)
  ).body.id;
  await ua
    .post('/memberships', {
      email: 'l1p4@example.test',
      scopeType: 'CLASS',
      scopeId: ids.c1,
      roles: ['LECTURER'],
    })
    .expect(201);
  t.l1 = (await activatedUser(app, 'l1p4@example.test')).token;
  const roles = ['CEO', 'CMO', 'CSO', 'COO', 'CFO'];
  const rows = Array.from({ length: 10 }, (_, i) => [
    `P4SV${i + 1}`,
    `Student ${i + 1}`,
    `p4sv${i + 1}@student.example.test`,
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
  for (const n of [1, 2, 6, 7])
    t[`sv${n}`] = (await activatedUser(app, `p4sv${n}@student.example.test`)).token;
  const teams = (await api(app, t.l1).get(`/classes/${ids.c1}/teams`).expect(200)).body as {
    name: string;
    companyId: string;
  }[];
  ids.coA = teams.find((x) => x.name === 'Group A')!.companyId;
  ids.coB = teams.find((x) => x.name === 'Group B')!.companyId;
  await activate(ids.coA, t.sv1, t.sv2, 'agri-coffee-tea');
  await activate(ids.coB, t.sv6, t.sv7, 'handicrafts');

  ids.P1 = await listedProduct(t.sv1, ids.coA, {
    sku: 'VGC-DRIP-001',
    name: { en: 'Vietnamese Premium Drip Coffee', vi: 'Cà phê túi lọc cao cấp' },
    categoryId: 'coffee',
    unit: 'box',
    currency: 'USD',
    retailPriceMinor: 1200,
    moq: 100,
    wholesaleTiers: [
      { minQty: 100, unitPriceMinor: 800 },
      { minQty: 1000, unitPriceMinor: 550 },
    ],
    allowedMarkets: ['JP', 'SG'],
    certifications: ['HACCP (declared)'],
  });
  ids.P2 = await listedProduct(t.sv1, ids.coA, {
    sku: 'TEA-OOLONG',
    name: { en: 'Oolong Tea', vi: 'Trà Ô long' },
    categoryId: 'tea',
    unit: 'pack',
    currency: 'JPY',
    retailPriceMinor: 1500,
    moq: 10,
    allowedMarkets: ['JP'],
  });
  ids.P3 = (
    await api(app, t.sv1)
      .post(`/companies/${ids.coA}/products`, {
        sku: 'DRAFT-COFFEE',
        name: { en: 'Secret draft coffee' },
        categoryId: 'coffee',
        unit: 'box',
        currency: 'USD',
        retailPriceMinor: 100,
        moq: 1,
      })
      .expect(201)
  ).body.id;
  ids.P4 = await listedProduct(t.sv6, ids.coB, {
    sku: 'BB-TRAY',
    name: { en: 'Bamboo Serving Tray', vi: 'Khay tre' },
    categoryId: 'bamboo-rattan',
    unit: 'piece',
    currency: 'EUR',
    retailPriceMinor: 920,
    moq: 50,
    allowedMarkets: ['DE', 'EU'],
    preorder: true,
  });
  await api(app, t.sv1)
    .post(`/companies/${ids.coA}/inventory/transactions`, {
      type: 'RECEIPT',
      warehouseId: `${ids.coA}-main`,
      sku: 'VGC-DRIP-001',
      quantity: 100,
      lotNumber: 'L1',
      expiryDate: '2027-06-01',
    })
    .set('Idempotency-Key', `p4-${++seq}-receipt`)
    .expect(201);
}, 300_000);

afterAll(async () => {
  await app?.close();
});

const search = (qs = '', token = t.sv6) =>
  api(app, token)
    .get(`/public/products${qs ? `?${qs}` : ''}`)
    .expect(200);

describe('marketplace visibility (T07)', () => {
  it('requires sign-in in the training environment', async () => {
    await api(app).get('/public/products').expect(401);
    await api(app).get('/public/home').expect(401);
  });

  it('lists only approved & published products, across companies', async () => {
    const res = await search();
    expect(names(res.body.items)).toEqual(['P1', 'P2', 'P4']);
    const p2 = res.body.items.find((i: { id: string }) => i.id === ids.P2);
    expect(p2.availability).toBe('OUT_OF_STOCK');
    expect(p2.supplier).toMatchObject({ name: 'Alpha Coffee', slug: 'alpha-coffee' });
  });

  it('product detail exposes public fields only; drafts are 404', async () => {
    const res = await api(app, t.sv6).get(`/public/products/${ids.P1}?currency=JPY`).expect(200);
    expect(res.body.product).toMatchObject({
      sku: 'VGC-DRIP-001',
      availability: 'IN_STOCK',
      minPriceMinor: 550,
      maxPriceMinor: 1200,
      simulated: true,
    });
    expect(res.body.supplier).toMatchObject({
      id: ids.coA,
      slug: 'alpha-coffee',
      verificationStatus: 'SIMULATED',
    });
    expect(res.body.display).toMatchObject({
      currency: 'JPY',
      retailPriceMinor: 1800,
      tiers: [
        { minQty: 100, unitPriceMinor: 1200 },
        { minQty: 1000, unitPriceMinor: 825 },
      ],
    });
    const json = JSON.stringify(res.body);
    for (const leak of [
      'costPriceMinor',
      'keywords',
      'createdBy',
      'tenantId',
      'classId',
      'stockAvailable',
      'lowStockThreshold',
    ])
      expect(json).not.toContain(leak);
    await api(app, t.sv6).get(`/public/products/${ids.P3}`).expect(404);
  });

  it('unpublishing removes a product from the marketplace', async () => {
    await api(app, t.sv1).post(`/products/${ids.P2}/unpublish`).expect(201);
    expect(names((await search()).body.items)).toEqual(['P1', 'P4']);
    await api(app, t.sv1).post(`/products/${ids.P2}/publish`).expect(201);
  });
});

describe('search & filters (spec 14)', () => {
  it('finds by English, Vietnamese without accents and SKU', async () => {
    expect(names((await search('q=coffee')).body.items)).toEqual(['P1']);
    expect(names((await search('q=ca%20phe')).body.items)).toEqual(['P1']);
    expect((await search('q=VGC-DRIP-001')).body.items[0].id).toBe(ids.P1);
  });

  it('filters by category (incl. sub-categories), market, MOQ, certification, stock and supplier', async () => {
    expect(names((await search('category=agri-coffee-tea')).body.items)).toEqual(['P1', 'P2']);
    expect(names((await search('category=coffee')).body.items)).toEqual(['P1']);
    expect(names((await search('market=DE')).body.items)).toEqual(['P4']);
    expect(names((await search('moqMax=60')).body.items)).toEqual(['P2', 'P4']);
    expect(names((await search('certified=true')).body.items)).toEqual(['P1']);
    expect(names((await search('inStock=true')).body.items)).toEqual(['P1', 'P4']); // P4 is pre-order
    expect(names((await search('supplier=beta')).body.items)).toEqual(['P4']);
  });

  it('filters and sorts by price across currencies and converts the display price', async () => {
    const res = await search('currency=EUR&maxPrice=9.00&sort=price_asc');
    expect(names(res.body.items)).toEqual(['P1']); // ¥1500 and €9.20 are above €9.00
    expect(res.body.items[0].display).toEqual({
      currency: 'EUR',
      minPriceMinor: 506,
      maxPriceMinor: 1104,
    });
    const asc = (await search('sort=price_asc')).body.items.map((i: { id: string }) => i.id);
    expect(asc[0]).toBe(ids.P1);
    const desc = (await search('sort=price_desc')).body.items.map((i: { id: string }) => i.id);
    expect(desc[desc.length - 1]).toBe(ids.P1);
    expect(res.body.fx.simulated).toBe(true);
  });

  it('returns facets and paginates', async () => {
    const res = await search('limit=2');
    expect(res.body).toMatchObject({ total: 3, nextOffset: 2 });
    expect(res.body.facets.categories).toEqual(
      expect.arrayContaining([
        { key: 'agri-coffee-tea', count: 2 },
        { key: 'handicrafts', count: 1 },
      ]),
    );
    const next = await search('limit=2&offset=2');
    expect(next.body.items).toHaveLength(1);
    expect(next.body.nextOffset).toBeNull();
  });

  it('suggests corrections and autocompletes', async () => {
    const res = await search('q=cofee');
    expect(res.body.total).toBe(0);
    expect(res.body.didYouMean).toBe('coffee');
    const sug = await api(app, t.sv6).get('/public/suggest?q=cof').expect(200);
    expect(sug.body.terms).toContain('coffee');
    const sug2 = await api(app, t.sv6).get('/public/suggest?q=khay').expect(200);
    expect(sug2.body.products.map((p: { id: string }) => p.id)).toEqual([ids.P4]);
  });

  it('keeps a private search history that the user can clear', async () => {
    const h = await api(app, t.sv6).get('/me/search-history').expect(200);
    expect(h.body.map((e: { q: string }) => e.q)).toEqual(
      expect.arrayContaining(['cofee', 'coffee', 'ca phe']),
    );
    expect((await api(app, t.sv1).get('/me/search-history').expect(200)).body).toEqual([]);
    await api(app, t.sv6).delete('/me/search-history').expect(200);
    expect((await api(app, t.sv6).get('/me/search-history').expect(200)).body).toEqual([]);
  });

  it('shows similar products from the same category family', async () => {
    const res = await api(app, t.sv6).get(`/public/products/${ids.P1}/similar`).expect(200);
    expect(names(res.body)).toEqual(['P2']);
  });
});

describe('suppliers, home and exchange rates', () => {
  it('lists active suppliers with published stores and product counts', async () => {
    const res = await api(app, t.sv1).get('/public/suppliers').expect(200);
    expect(
      res.body.items.map((s: { name: string; productCount: number }) => [s.name, s.productCount]),
    ).toEqual([
      ['Alpha Coffee', 2],
      ['Beta Bamboo', 1],
    ]);
    const handicrafts = await api(app, t.sv1)
      .get('/public/suppliers?industry=handicrafts')
      .expect(200);
    expect(handicrafts.body.items.map((s: { name: string }) => s.name)).toEqual(['Beta Bamboo']);
  });

  it('home page sections contain listed products only', async () => {
    const res = await api(app, t.sv1).get('/public/home?currency=VND').expect(200);
    expect(names(res.body.featured)).toEqual(['P1', 'P2', 'P4']);
    expect(names(res.body.byMarket.JP)).toEqual(['P1', 'P2']);
    expect(res.body.categories.length).toBeGreaterThanOrEqual(10);
    expect(res.body.suppliers).toHaveLength(2);
    const p1 = res.body.featured.find((i: { id: string }) => i.id === ids.P1);
    expect(p1.display).toEqual({ currency: 'VND', minPriceMinor: 139700, maxPriceMinor: 304800 });
  });

  it('only catalogue admins change exchange rates; prices follow', async () => {
    const before = await api(app, t.sv1).get('/public/exchange-rates').expect(200);
    expect(before.body).toMatchObject({ base: 'USD', simulated: true });
    await api(app, t.sv1)
      .put('/admin/exchange-rates', { rates: { EUR: '0.9' } })
      .expect(403);
    await api(app, t.sa)
      .put('/admin/exchange-rates', { rates: { USD: '2' } })
      .expect(422);
    await api(app, t.sa)
      .put('/admin/exchange-rates', {
        rates: { EUR: '0.9' },
        source: 'Lecturer scenario: EUR strengthens',
      })
      .expect(200);
    const res = await search('q=coffee&currency=EUR');
    expect(res.body.items[0].display.minPriceMinor).toBe(495);
    expect(res.body.fx.source).toBe('Lecturer scenario: EUR strengthens');
  });
});
