/**
 * Phase 10 tests – scheduled maintenance (unpaid checkouts, expired RFQs, follow-up reminders) and
 * the evidence upload limit. The job endpoint itself only accepts the scheduler's Google token.
 */
import type { INestApplication } from '@nestjs/common';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MaintenanceService } from '../../src/modules/jobs/maintenance.service.js';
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
  t.sa = (await makeSuperAdmin(app, 'sa10@example.test')).token;
  const sa = api(app, t.sa);
  await sa.post('/admin/catalog/bootstrap').expect(201);
  await sa
    .post('/universities', { name: 'University A', shortName: 'UA', slug: 'uni-a' })
    .expect(201);
  await sa
    .post('/memberships', {
      email: 'ua10@example.test',
      scopeType: 'UNIVERSITY',
      scopeId: 'uni-a',
      roles: ['UNIVERSITY_ADMIN'],
    })
    .expect(201);
  const ua = api(app, (await activatedUser(app, 'ua10@example.test')).token);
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
  const c1 = await makeClass(ua, sem, course, 'P10C1', 'l1p10@example.test', {
    prefix: 'p10sv',
    groups: [
      { name: 'Group A', company: 'Alpha Coffee', size: 5 },
      { name: 'Group B', company: 'Beta Bamboo', size: 5 },
    ],
  });
  const c2 = await makeClass(ua, sem, course, 'P10C2', 'l2p10@example.test', {
    prefix: 'p10cc',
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
    t[`sv${n}`] = (await activatedUser(app, `p10sv${n}@student.example.test`)).token;
  for (const n of [1, 2])
    t[`cc${n}`] = (await activatedUser(app, `p10cc${n}@student.example.test`)).token;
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
  t.b1 = (await activatedUser(app, 'b1p10@buyer.example.test')).token;
  t.b2 = (await activatedUser(app, 'b2p10@buyer.example.test')).token;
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

const run = () => app.get(MaintenanceService).run();
const backdate = (paymentId: string, hours: number) =>
  getFirestore()
    .collection('payments')
    .doc(paymentId)
    .update({ createdAt: Timestamp.fromMillis(Date.now() - hours * 3_600_000) });
const stock = async () =>
  (await api(app, t.sv1).get(`/products/${ids.PA}`).expect(200)).body.product.stockAvailable;

describe('Scheduled maintenance', () => {
  it('is closed to everyone but the scheduler', async () => {
    await api(app).post('/internal/jobs/maintenance').expect(403);
    await api(app, t.sa).post('/internal/jobs/maintenance').expect(403);
  });

  it('cancels old unpaid retail checkouts and returns stock and voucher; keeps recent and paid ones', async () => {
    await api(app, t.sv2).post(`/companies/${ids.coA}/vouchers`, voucher()).expect(201);
    const before = await stock();
    await add(t.b1, ids.PA, 2);
    const old = (await checkout(t.b1, ['WELCOME10']).expect(201)).body;
    await add(t.b1, ids.PA, 1);
    const recent = (await checkout(t.b1).expect(201)).body;
    await add(t.b2, ids.PA, 1);
    const paid = (await checkout(t.b2).expect(201)).body;
    await pay(t.b2, paid.payment.id);
    await backdate(old.payment.id, 25);
    await backdate(recent.payment.id, 23);
    await backdate(paid.payment.id, 25);
    expect(await stock()).toBe(before - 4);
    expect((await run()).expiredCheckouts).toBe(1);
    expect((await run()).expiredCheckouts).toBe(0);
    expect(await stock()).toBe(before - 2);
    expect(await usedCount('WELCOME10')).toBe(0);
    const g = (await api(app, t.b1).get(`/checkouts/${old.groupId}`).expect(200)).body;
    expect(g.orders[0]).toMatchObject({ status: 'CANCELLED', paymentStatus: 'UNPAID' });
    expect(g.orders[0].timeline.at(-1).event).toBe('PAYMENT_EXPIRED');
    // a late payment can no longer bring it back
    await api(app, t.b1)
      .post(`/payments/${old.payment.id}/simulate`, { outcome: 'SUCCESS' })
      .expect(409);
    await api(app, t.b1).post(`/checkouts/${old.groupId}/cancel`).expect(409);
  });

  it('expires RFQs, closes their CRM leads and reminds about follow-ups once', async () => {
    const rfq = (
      await api(app, t.b2)
        .post('/rfqs', {
          productName: 'Drip coffee',
          categoryId: 'coffee',
          quantity: 100,
          unit: 'box',
          specifications: 'Robusta, 10 bags per box.',
          destinationCountry: 'US',
        })
        .expect(201)
    ).body.rfq.id as string;
    await getFirestore()
      .collection('rfqs')
      .doc(rfq)
      .update({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    await api(app, t.sv3)
      .post(`/companies/${ids.coA}/crm/leads`, {
        name: 'Fair contact',
        type: 'AGENT',
        nextFollowUpAt: '2026-01-05',
      })
      .expect(201);
    expect(await run()).toMatchObject({ expiredRfqs: 1, followUpReminders: 1 });
    expect(await run()).toMatchObject({ expiredRfqs: 0, followUpReminders: 0 });
    const leads = (await api(app, t.sv3).get(`/companies/${ids.coA}/crm`).expect(200)).body.leads;
    expect(leads.find((l: { rfqId: string }) => l.rfqId === rfq)).toMatchObject({
      stage: 'LOST',
      lostReason: 'EXPIRED',
    });
    const notes = (await api(app, t.sv3).get('/me/notifications').expect(200)).body.items;
    expect(notes.filter((n: { type: string }) => n.type === 'LEAD_FOLLOW_UP')).toHaveLength(1);
  });
});

describe('Evidence files up to 5 MB', () => {
  it('accepts 4.9 MB, refuses more than 5 MB with a clear error, and other routes stay small', async () => {
    const a = (
      await api(app, t.l1)
        .post(`/classes/${ids.c1}/assignments`, {
          week: 1,
          title: { en: 'Report' },
          type: 'TEAM',
          dueAt: new Date(Date.now() + day).toISOString(),
        })
        .expect(201)
    ).body.id;
    await api(app, t.l1).post(`/assignments/${a}/publish`).expect(201);
    const pdf = (mb: number) =>
      Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(mb * 1024 * 1024)]).toString('base64');
    const up = (mb: number) =>
      api(app, t.sv1).post(`/assignments/${a}/my-submission/files`, {
        fileName: 'r.pdf',
        contentBase64: pdf(mb),
      });
    await up(4.9).expect(201);
    await up(5.1).expect(422);
    await api(app, t.sv1)
      .post(`/companies/${ids.coA}/ai/coach`, { question: pdf(4) })
      .expect(413);
  });
});
