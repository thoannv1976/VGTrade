/**
 * Phase 6 acceptance tests – B2B: RFQs matched to suitable suppliers (T12), quotation versions
 * kept immutable through negotiation (T13), permissions, comparison, PDFs, acceptance into a B2B
 * order with a proforma invoice, samples, and buyer–supplier chat (masking, block, report).
 */
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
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

beforeAll(async () => {
  await resetEmulators();
  app = await createApp();
  t.sa = (await makeSuperAdmin(app, 'sa6@example.test')).token;
  const sa = api(app, t.sa);
  await sa.post('/admin/catalog/bootstrap').expect(201);
  await sa
    .post('/universities', { name: 'University A', shortName: 'UA', slug: 'uni-a' })
    .expect(201);
  await sa
    .post('/memberships', {
      email: 'ua6@example.test',
      scopeType: 'UNIVERSITY',
      scopeId: 'uni-a',
      roles: ['UNIVERSITY_ADMIN'],
    })
    .expect(201);
  const ua = api(app, (await activatedUser(app, 'ua6@example.test')).token);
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
        code: 'P6C1',
        name: 'Class 1',
        semesterId: sem,
        courseId: course,
      })
      .expect(201)
  ).body.id;
  await ua
    .post('/memberships', {
      email: 'l1p6@example.test',
      scopeType: 'CLASS',
      scopeId: ids.c1,
      roles: ['LECTURER'],
    })
    .expect(201);
  t.l1 = (await activatedUser(app, 'l1p6@example.test')).token;
  const roles = ['CEO', 'CMO', 'CSO', 'COO', 'CFO'];
  const rows = Array.from({ length: 10 }, (_, i) => [
    `P6SV${i + 1}`,
    `Student ${i + 1}`,
    `p6sv${i + 1}@student.example.test`,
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
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8])
    t[`sv${n}`] = (await activatedUser(app, `p6sv${n}@student.example.test`)).token;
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
    t[b] = (await activatedUser(app, `${b}p6@buyer.example.test`)).token;
}, 300_000);

afterAll(async () => {
  await app?.close();
});

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const RFQ = {
  productName: 'Robusta drip coffee bags',
  categoryId: 'coffee',
  quantity: 2000,
  unit: 'box',
  specifications: 'Robusta 100%, 10 bags per box, private label printing on the box.',
  destinationCountry: 'US',
  destinationPort: 'Los Angeles',
  shippingMode: 'SEA_LCL',
  preferredIncoterm: 'CIF',
  certificationsRequired: ['HACCP'],
};
const draft = (over: Record<string, unknown> = {}) => ({
  currency: 'USD',
  items: [
    {
      productId: ids.P1,
      description: 'Drip coffee, 10 bags/box',
      quantity: 2000,
      unit: 'box',
      unitPriceMinor: 700,
    },
  ],
  freightMinor: 90_000,
  insuranceMinor: 0,
  incoterm: 'CIF',
  namedPlace: 'Los Angeles',
  validUntil: inDays(30),
  paymentTerms: 'TT_30_70',
  leadTimeDays: 30,
  sample: { available: true, priceMinor: 500, quantity: 2 },
  ...over,
});
const binary = (r: request.Test) =>
  r.buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });

describe('RFQs & supplier matching (T12)', () => {
  it('creates an RFQ matched to suppliers in the same category family, excluding non-matching ones', async () => {
    const res = await api(app, t.b1).post('/rfqs', RFQ).expect(201);
    ids.rfq = res.body.rfq.id;
    expect(res.body.rfq.number).toMatch(/^RFQ-\d{4}-\d{6}$/);
    const companies = res.body.matches.map((m: { companyId: string }) => m.companyId);
    expect(companies).toContain(ids.coA);
    expect(companies).not.toContain(ids.coB);
    const a = res.body.matches.find((m: { companyId: string }) => m.companyId === ids.coA);
    expect(a.reasons).toEqual(expect.arrayContaining(['SAME_CATEGORY', 'SHIPS_TO_DESTINATION']));
  });

  it("appears in the matched supplier's inbox and notifications, buyer identity hidden", async () => {
    const inbox = (await api(app, t.sv3).get(`/companies/${ids.coA}/rfqs`).expect(200)).body;
    const r = inbox.find((x: { id: string }) => x.id === ids.rfq);
    expect(r).toBeDefined();
    expect(r.buyerUid).toBeUndefined();
    expect(r.match.score).toBeGreaterThanOrEqual(70);
    const notes = (await api(app, t.sv3).get('/me/notifications').expect(200)).body;
    const n = notes.items.find((x: { type: string }) => x.type === 'RFQ_MATCHED');
    expect(n).toBeDefined();
    await api(app, t.sv3).post(`/me/notifications/${n.id}/read`).expect(201);
    await api(app, t.b2).post(`/me/notifications/${n.id}/read`).expect(404);
    await api(app, t.sv6).get(`/companies/${ids.coA}/rfqs`).expect(403);
  });

  it('public RFQs are on the board; the buyer and their own company do not see their own', async () => {
    const board = (await api(app, t.sv6).get('/rfqs/board').expect(200)).body;
    expect(board.map((r: { id: string }) => r.id)).toContain(ids.rfq);
    const mine = (await api(app, t.b1).get('/rfqs/board').expect(200)).body;
    expect(mine.map((r: { id: string }) => r.id)).not.toContain(ids.rfq);
    // a student of Beta asks for bamboo; Beta itself is excluded from matching and quoting
    const own = await api(app, t.sv6)
      .post('/rfqs', {
        ...RFQ,
        productName: 'Bamboo trays',
        categoryId: 'bamboo-rattan',
        unit: 'piece',
      })
      .expect(201);
    expect(own.body.matches.map((m: { companyId: string }) => m.companyId)).not.toContain(ids.coB);
    await api(app, t.sv8)
      .put(`/rfqs/${own.body.rfq.id}/quotations/${ids.coB}`, draft())
      .expect(409);
    const board8 = (await api(app, t.sv8).get('/rfqs/board').expect(200)).body;
    expect(board8.map((r: { id: string }) => r.id)).not.toContain(own.body.rfq.id);
  });

  it('invited RFQs go to one supplier only', async () => {
    const res = await api(app, t.b2)
      .post('/rfqs', {
        ...RFQ,
        productName: 'Bamboo trays',
        categoryId: 'bamboo-rattan',
        unit: 'piece',
        invitedCompanyId: ids.coB,
        productId: ids.P3,
      })
      .expect(201);
    expect(res.body.matches).toEqual([{ companyId: ids.coB, score: 100, reasons: ['INVITED'] }]);
    await api(app, t.sv3).get(`/rfqs/${res.body.rfq.id}`).expect(404);
    await api(app, t.sv3)
      .put(`/rfqs/${res.body.rfq.id}/quotations/${ids.coA}`, draft())
      .expect(403);
    await api(app, t.sv6)
      .post('/rfqs', { ...RFQ, invitedCompanyId: ids.coB })
      .expect(409);
    await api(app, t.b1)
      .post('/rfqs', { ...RFQ, categoryId: 'no-such-cat' })
      .expect(422);
  });
});

describe('Quotations: permissions, versions & negotiation (T13)', () => {
  it('only roles with quotations.manage (CEO/CSO) prepare quotations', async () => {
    await api(app, t.sv2).put(`/rfqs/${ids.rfq}/quotations/${ids.coA}`, draft()).expect(403); // CMO
    await api(app, t.sv3).put(`/rfqs/${ids.rfq}/quotations/${ids.coB}`, draft()).expect(403); // other company
    const res = await api(app, t.sv3)
      .put(`/rfqs/${ids.rfq}/quotations/${ids.coA}`, draft())
      .expect(200);
    ids.qA = res.body.quotation.id;
    expect(res.body.quotation.status).toBe('DRAFT');
    // the buyer sees nothing of an unsent draft
    const asBuyer = (await api(app, t.b1).get(`/quotations/${ids.qA}`).expect(200)).body;
    expect(asBuyer.quotation.draft).toBeNull();
    expect(asBuyer.versions).toHaveLength(0);
    await api(app, t.sv6).get(`/quotations/${ids.qA}`).expect(404);
    // the original match reasons survive the first draft
    const inbox = (await api(app, t.sv3).get(`/companies/${ids.coA}/rfqs`).expect(200)).body;
    expect(inbox.find((x: { id: string }) => x.id === ids.rfq).match.reasons).toContain(
      'SAME_CATEGORY',
    );
  });

  it('sending freezes v1 with totals and Incoterms 2020 warnings', async () => {
    const res = await api(app, t.sv3).post(`/quotations/${ids.qA}/send`).expect(201);
    expect(res.body.quotation).toMatchObject({ status: 'SENT', currentVersion: 1 });
    const v1 = res.body.versions[0];
    expect(v1).toMatchObject({
      version: 1,
      subtotalMinor: 1_400_000,
      totalMinor: 1_490_000,
      incotermsVersion: '2020',
    });
    expect(v1.warnings.join(' ')).toMatch(/CIF: the seller must insure/);
    await api(app, t.sv3).post(`/quotations/${ids.qA}/send`).expect(409); // nothing new to send
  });

  it('buyer counter-offers; supplier sends v2; v1 stays unchanged and only v2 can be accepted', async () => {
    await api(app, t.sv3)
      .post(`/quotations/${ids.qA}/counter`, { message: 'Too high' })
      .expect(404);
    const c = await api(app, t.b1)
      .post(`/quotations/${ids.qA}/counter`, {
        message: 'Can you do 6.50 USD with insurance included?',
        targetUnitPriceMinor: 650,
      })
      .expect(201);
    expect(c.body.quotation.status).toBe('NEGOTIATING');
    await api(app, t.sv3)
      .put(
        `/rfqs/${ids.rfq}/quotations/${ids.coA}`,
        draft({
          items: [
            {
              productId: ids.P1,
              description: 'Drip coffee, 10 bags/box',
              quantity: 2000,
              unit: 'box',
              unitPriceMinor: 650,
            },
          ],
          insuranceMinor: 15_000,
        }),
      )
      .expect(200);
    const res = await api(app, t.sv1).post(`/quotations/${ids.qA}/send`).expect(201); // CEO may send too
    expect(res.body.versions.map((v: { version: number }) => v.version)).toEqual([1, 2]);
    expect(res.body.versions[0].items[0].unitPriceMinor).toBe(700);
    expect(res.body.versions[1]).toMatchObject({ totalMinor: 1_405_000, warnings: [] });
    await api(app, t.b1).post(`/quotations/${ids.qA}/accept`, { version: 1 }).expect(409);
  });

  it('a second supplier self-selects from the board; the buyer compares in one currency', async () => {
    await api(app, t.sv8)
      .put(
        `/rfqs/${ids.rfq}/quotations/${ids.coB}`,
        draft({
          currency: 'EUR',
          items: [
            {
              description: 'Coffee bags (sourced)',
              quantity: 2000,
              unit: 'box',
              unitPriceMinor: 600,
            },
          ],
          incoterm: 'FOB',
          namedPlace: 'Ho Chi Minh City',
          freightMinor: 0,
          sample: { available: false },
        }),
      )
      .expect(200);
    ids.qB = `${ids.rfq}-${ids.coB}`;
    const inboxB = (await api(app, t.sv8).get(`/companies/${ids.coB}/rfqs`).expect(200)).body;
    expect(inboxB.find((x: { id: string }) => x.id === ids.rfq).match.reasons).toEqual([
      'SELF_SELECTED',
    ]);
    await api(app, t.sv8).post(`/quotations/${ids.qB}/send`).expect(201);
    const cmp = (await api(app, t.b1).get(`/rfqs/${ids.rfq}/quotations?currency=USD`).expect(200))
      .body;
    expect(cmp).toHaveLength(2);
    for (const q of cmp) expect(q.compare.currency).toBe('USD');
    expect(cmp[0].compare.totalMinor).toBeLessThanOrEqual(cmp[1].compare.totalMinor);
    await api(app, t.sv3).get(`/rfqs/${ids.rfq}/quotations`).expect(404);
  });

  it('exports a quotation version as PDF for the parties only', async () => {
    const res = await binary(api(app, t.b1).get(`/quotations/${ids.qA}/versions/2/pdf`)).expect(
      200,
    );
    expect(res.headers['content-type']).toContain('application/pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await binary(api(app, t.sv3).get(`/quotations/${ids.qA}/versions/1/pdf`)).expect(200);
    await api(app, t.sv6).get(`/quotations/${ids.qA}/versions/1/pdf`).expect(404);
    await api(app, t.b1).get(`/quotations/${ids.qA}/versions/9/pdf`).expect(404);
  });
});

describe('Acceptance, proforma invoice & samples', () => {
  it('a sample order is created from the quoted sample price', async () => {
    const res = await api(app, t.b1).post(`/quotations/${ids.qA}/sample-order`).expect(201);
    const o = (await api(app, t.b1).get(`/orders/${res.body.order.id}`).expect(200)).body.order;
    expect(o).toMatchObject({ type: 'B2B_SAMPLE', subtotalMinor: 1000, status: 'PENDING' });
    expect(o.shippingMinor).toBeGreaterThan(0);
    await api(app, t.b1).post(`/quotations/${ids.qB}/sample-order`).expect(409);
  });

  it('accepting the latest version awards the RFQ, creates the B2B order and the proforma invoice', async () => {
    await api(app, t.sv3).post(`/quotations/${ids.qA}/accept`, { version: 2 }).expect(404);
    const res = await api(app, t.b1)
      .post(`/quotations/${ids.qA}/accept`, { version: 2 })
      .expect(201);
    ids.order = res.body.order.id;
    ids.pi = res.body.proformaInvoice.id;
    expect(res.body.proformaInvoice.number).toMatch(/^PI-\d{4}-\d{6}$/);
    expect(res.body.quotation.status).toBe('ACCEPTED');
    const rfq = (await api(app, t.b1).get(`/rfqs/${ids.rfq}`).expect(200)).body.rfq;
    expect(rfq.status).toBe('AWARDED');
    const other = (await api(app, t.sv8).get(`/quotations/${ids.qB}`).expect(200)).body.quotation;
    expect(other.status).toBe('NOT_SELECTED');
    await api(app, t.b1).post(`/quotations/${ids.qB}/accept`, { version: 1 }).expect(409);
    await api(app, t.sv3).put(`/rfqs/${ids.rfq}/quotations/${ids.coA}`, draft()).expect(409);

    const o = (await api(app, t.b1).get(`/orders/${ids.order}`).expect(200)).body.order;
    expect(o).toMatchObject({
      type: 'B2B',
      totalMinor: 1_405_000,
      paymentCurrency: 'USD',
      incoterm: 'CIF',
      quotationVersion: 2,
      companyId: ids.coA,
    });
    expect(o.paymentId).toBe(res.body.payment.id);
    const sellerList = (await api(app, t.sv1).get(`/companies/${ids.coA}/orders`).expect(200)).body;
    expect(JSON.stringify(sellerList)).toContain(ids.order);
    // simulated T/T payment marks the order paid
    await api(app, t.b1)
      .post(`/payments/${res.body.payment.id}/simulate`, { outcome: 'SUCCESS' })
      .expect(201);
    const paid = (await api(app, t.b1).get(`/orders/${ids.order}`).expect(200)).body.order;
    expect(paid).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' });
  });

  it('the proforma invoice PDF is available to the buyer and the seller only', async () => {
    const res = await binary(api(app, t.b1).get(`/documents/${ids.pi}/pdf`)).expect(200);
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await binary(api(app, t.sv1).get(`/documents/${ids.pi}/pdf`)).expect(200);
    await api(app, t.sv6).get(`/documents/${ids.pi}/pdf`).expect(404);
  });

  it('the buyer can cancel an open RFQ; quoting on it is then refused', async () => {
    const r = await api(app, t.b2)
      .post('/rfqs', { ...RFQ, productName: 'Oolong tea', categoryId: 'tea', unit: 'pack' })
      .expect(201);
    await api(app, t.sv6).post(`/rfqs/${r.body.rfq.id}/close`).expect(404);
    await api(app, t.b2).post(`/rfqs/${r.body.rfq.id}/close`).expect(201);
    await api(app, t.sv3).put(`/rfqs/${r.body.rfq.id}/quotations/${ids.coA}`, draft()).expect(409);
    const mine = (await api(app, t.b2).get('/me/rfqs').expect(200)).body;
    expect(mine.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Buyer–supplier chat', () => {
  it('starts a conversation; contact details are masked', async () => {
    const res = await api(app, t.b1)
      .post('/conversations', {
        companyId: ids.coA,
        productId: ids.P1,
        message: 'Hi, email me at jane@example.test or call +1 415 555 0100',
      })
      .expect(201);
    ids.conv = res.body.conversation.id;
    const m = res.body.messages[0];
    expect(m.text).toContain('[email hidden]');
    expect(m.text).toContain('[phone hidden]');
    expect(m.link).toEqual({ type: 'PRODUCT', id: ids.P1 });
    await api(app, t.sv1)
      .post('/conversations', { companyId: ids.coA, message: 'self' })
      .expect(409);
  });

  it('the sales team replies; other members read only; outsiders see nothing', async () => {
    const list = (await api(app, t.sv3).get(`/companies/${ids.coA}/conversations`).expect(200))
      .body;
    expect(list[0]).toMatchObject({ id: ids.conv, unreadSeller: 1 });
    await api(app, t.sv3)
      .post(`/conversations/${ids.conv}/messages`, {
        text: 'Thanks! See our quotation.',
        link: { type: 'QUOTATION', id: ids.qA },
      })
      .expect(201);
    const asCoo = (await api(app, t.sv4).get(`/conversations/${ids.conv}`).expect(200)).body;
    expect(asCoo.canReply).toBe(false);
    await api(app, t.sv4)
      .post(`/conversations/${ids.conv}/messages`, { text: 'hello' })
      .expect(403);
    await api(app, t.sv2)
      .post(`/conversations/${ids.conv}/messages`, { text: 'CMO here' })
      .expect(201);
    await api(app, t.sv6).get(`/conversations/${ids.conv}`).expect(404);
    const mine = (await api(app, t.b1).get('/me/conversations').expect(200)).body;
    expect(mine[0]).toMatchObject({ id: ids.conv, unreadBuyer: 2 });
    const thread = (await api(app, t.b1).get(`/conversations/${ids.conv}`).expect(200)).body;
    expect(thread.messages).toHaveLength(3);
    ids.sellerMsg = thread.messages[1].id;
  });

  it('report and block', async () => {
    await api(app, t.b1)
      .post(`/conversations/${ids.conv}/messages/${ids.sellerMsg}/report`, { reason: 'spam link' })
      .expect(201);
    const firstMsg = (await api(app, t.b1).get(`/conversations/${ids.conv}`).expect(200)).body
      .messages[0].id;
    await api(app, t.b1)
      .post(`/conversations/${ids.conv}/messages/${firstMsg}/report`, { reason: 'own' })
      .expect(409);
    await api(app, t.b1).post(`/conversations/${ids.conv}/block`).expect(201);
    await api(app, t.sv3)
      .post(`/conversations/${ids.conv}/messages`, { text: 'anyone?' })
      .expect(409);
    await api(app, t.sv3).post(`/conversations/${ids.conv}/unblock`).expect(403);
    await api(app, t.b1).post(`/conversations/${ids.conv}/unblock`).expect(201);
    await api(app, t.sv3)
      .post(`/conversations/${ids.conv}/messages`, { text: 'Back again' })
      .expect(201);
  });
});
