/**
 * Phase 7 acceptance tests – Education Center: class simulation (capital, ad budget), business
 * scenarios applied to the right class only (T16), weekly assignments and submissions with evidence,
 * rubric-based team/individual grading stored with its rubric and evidence (T17), publication,
 * CSV export, leaderboard visibility and activity overview.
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

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n').toString('base64');
const binary = (r: request.Test) =>
  r.buffer(true).parse((res, cb) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });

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
  t.sa = (await makeSuperAdmin(app, 'sa7@example.test')).token;
  const sa = api(app, t.sa);
  await sa.post('/admin/catalog/bootstrap').expect(201);
  await sa
    .post('/universities', { name: 'University A', shortName: 'UA', slug: 'uni-a' })
    .expect(201);
  await sa
    .post('/memberships', {
      email: 'ua7@example.test',
      scopeType: 'UNIVERSITY',
      scopeId: 'uni-a',
      roles: ['UNIVERSITY_ADMIN'],
    })
    .expect(201);
  const ua = api(app, (await activatedUser(app, 'ua7@example.test')).token);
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
  const c1 = await makeClass(ua, sem, course, 'P7C1', 'l1p7@example.test', {
    prefix: 'p7sv',
    groups: [
      { name: 'Group A', company: 'Alpha Coffee', size: 5 },
      { name: 'Group B', company: 'Beta Bamboo', size: 5 },
    ],
  });
  const c2 = await makeClass(ua, sem, course, 'P7C2', 'l2p7@example.test', {
    prefix: 'p7cc',
    groups: [{ name: 'Group C', company: 'Gamma Ceramics', size: 5 }],
  });
  ids.c1 = c1.classId;
  ids.c2 = c2.classId;
  t.l1 = c1.lt;
  t.l2 = c2.lt;
  ids.coA = c1.teams.find((x) => x.name === 'Group A')!.companyId;
  ids.coB = c1.teams.find((x) => x.name === 'Group B')!.companyId;
  ids.coC = c2.teams.find((x) => x.name === 'Group C')!.companyId;
  for (const n of [1, 2, 3, 5, 6, 7])
    t[`sv${n}`] = (await activatedUser(app, `p7sv${n}@student.example.test`)).token;
  for (const n of [1, 2])
    t[`cc${n}`] = (await activatedUser(app, `p7cc${n}@student.example.test`)).token;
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
  t.b1 = (await activatedUser(app, 'b1p7@buyer.example.test')).token;
  await api(app, t.b1).post('/cart/items', { productId: ids.PA, quantity: 1 }).expect(201);
  await api(app, t.b1).post('/cart/items', { productId: ids.PC, quantity: 1 }).expect(201);
}, 300_000);

afterAll(async () => {
  await app?.close();
});

const shippingBySeller = async () => {
  const q = (
    await api(app, t.b1)
      .get('/checkout/quote?country=US&shippingMethod=STANDARD&paymentCurrency=USD')
      .expect(200)
  ).body;
  return Object.fromEntries(
    q.sellers.map((s: { companyId: string; shippingMinor: number }) => [
      s.companyId,
      s.shippingMinor,
    ]),
  ) as Record<string, number>;
};

describe('Class simulation configuration (EDU08–10)', () => {
  it('lecturer allocates virtual capital and an ad budget within it', async () => {
    const cfg = { initialCapitalMinor: 1_000_000, adBudgetMinor: 150_000, markets: ['US', 'JP'] };
    await api(app, t.sv1).put(`/classes/${ids.c1}/simulation`, cfg).expect(403);
    await api(app, t.l2).put(`/classes/${ids.c1}/simulation`, cfg).expect(403);
    await api(app, t.l1)
      .put(`/classes/${ids.c1}/simulation`, { ...cfg, adBudgetMinor: 2_000_000 })
      .expect(422);
    const res = await api(app, t.l1).put(`/classes/${ids.c1}/simulation`, cfg).expect(200);
    expect(res.body.totals).toMatchObject({
      companies: 2,
      capitalMinor: 2_000_000,
      adBudgetMinor: 300_000,
    });
    const asStudent = (await api(app, t.sv1).get(`/classes/${ids.c1}/simulation`).expect(200)).body;
    expect(asStudent.canManage).toBe(false);
    expect(asStudent.config.initialCapitalMinor).toBe(1_000_000);
  });
});

describe('Business scenarios apply to the right class only (T16)', () => {
  it('only the lecturer of the class can create scenarios, and only for its companies', async () => {
    const body = {
      templateKey: 'LOGISTICS_COST_UP',
      title: { en: 'Freight costs increase', vi: 'Chi phí vận chuyển tăng' },
      description: 'Carriers raise rates by 25%.',
      effects: { logisticsCostPct: 25 },
    };
    await api(app, t.l2).post(`/classes/${ids.c1}/scenarios`, body).expect(403);
    await api(app, t.sv1).post(`/classes/${ids.c1}/scenarios`, body).expect(403);
    await api(app, t.l1)
      .post(`/classes/${ids.c1}/scenarios`, { ...body, companyIds: [ids.coC] })
      .expect(422);
    ids.base = JSON.stringify(await shippingBySeller());
    const res = await api(app, t.l1).post(`/classes/${ids.c1}/scenarios`, body).expect(201);
    ids.scn = res.body.id;
    expect(res.body).toMatchObject({ classId: ids.c1, status: 'ACTIVE', simulated: true });
  });

  it('class 1 students see it, class 2 does not; the freight surcharge hits class 1 sellers only', async () => {
    const seen = (await api(app, t.sv1).get(`/classes/${ids.c1}/scenarios`).expect(200)).body;
    expect(seen.map((s: { id: string }) => s.id)).toContain(ids.scn);
    await api(app, t.cc1).get(`/classes/${ids.c1}/scenarios`).expect(403);
    expect((await api(app, t.cc1).get(`/classes/${ids.c2}/scenarios`).expect(200)).body).toEqual(
      [],
    );
    const base = JSON.parse(ids.base!) as Record<string, number>;
    const now = await shippingBySeller();
    expect(now[ids.coA!]).toBe(Math.round(base[ids.coA!]! * 1.25));
    expect(now[ids.coC!]).toBe(base[ids.coC!]);
    const notes = (await api(app, t.sv1).get('/me/notifications').expect(200)).body;
    expect(notes.items.some((n: { type: string }) => n.type === 'SCENARIO')).toBe(true);
    const notesC = (await api(app, t.cc1).get('/me/notifications').expect(200)).body;
    expect(notesC.items.some((n: { type: string }) => n.type === 'SCENARIO')).toBe(false);
  });

  it('a scenario targeted at one company is only visible to that company', async () => {
    const res = await api(app, t.l1)
      .post(`/classes/${ids.c1}/scenarios`, {
        templateKey: 'QUALITY_COMPLAINT',
        title: { en: 'Quality complaint' },
        description: 'A buyer reports damaged goods.',
        effects: {},
        companyIds: [ids.coB],
      })
      .expect(201);
    const a = (await api(app, t.sv1).get(`/classes/${ids.c1}/scenarios`).expect(200)).body;
    const b = (await api(app, t.sv6).get(`/classes/${ids.c1}/scenarios`).expect(200)).body;
    expect(a.map((s: { id: string }) => s.id)).not.toContain(res.body.id);
    expect(b.map((s: { id: string }) => s.id)).toContain(res.body.id);
    expect(
      (await api(app, t.l1).get(`/classes/${ids.c1}/scenarios`).expect(200)).body,
    ).toHaveLength(2);
  });

  it('ending the scenario restores normal freight rates', async () => {
    await api(app, t.l2).post(`/scenarios/${ids.scn}/end`).expect(403);
    await api(app, t.l1).post(`/scenarios/${ids.scn}/end`).expect(201);
    await api(app, t.l1).post(`/scenarios/${ids.scn}/end`).expect(409);
    expect(await shippingBySeller()).toEqual(JSON.parse(ids.base!));
  });
});

describe('Weekly assignments and submissions', () => {
  it('applies the 15-week plan once, as drafts hidden from students', async () => {
    await api(app, t.sv1)
      .post(`/classes/${ids.c1}/assignments/apply-plan`, { startDate: '2027-01-04' })
      .expect(403);
    expect(
      (
        await api(app, t.l1)
          .post(`/classes/${ids.c1}/assignments/apply-plan`, { startDate: '2027-01-04' })
          .expect(201)
      ).body,
    ).toEqual({ created: 15, skipped: 0 });
    expect(
      (
        await api(app, t.l1)
          .post(`/classes/${ids.c1}/assignments/apply-plan`, { startDate: '2027-01-04' })
          .expect(201)
      ).body.created,
    ).toBe(0);
    const all = (await api(app, t.l1).get(`/classes/${ids.c1}/assignments`).expect(200)).body.items;
    expect(all).toHaveLength(15);
    ids.w1 = all.find((a: { week: number }) => a.week === 1).id;
    ids.w2 = all.find((a: { week: number }) => a.week === 2).id;
    ids.w15 = all.find((a: { week: number }) => a.week === 15).id;
    expect(
      (await api(app, t.sv1).get(`/classes/${ids.c1}/assignments`).expect(200)).body.items,
    ).toHaveLength(0);
    await api(app, t.l1).post(`/assignments/${ids.w1}/publish`).expect(201);
    await api(app, t.l1).post(`/assignments/${ids.w15}/publish`).expect(201);
    const mine = (await api(app, t.sv1).get(`/classes/${ids.c1}/assignments`).expect(200)).body;
    expect(mine.items.map((a: { week: number }) => a.week)).toEqual([1, 15]);
    expect(mine.companyId).toBe(ids.coA);
  });

  it('team members attach evidence files and submit versions with a platform evidence snapshot', async () => {
    await api(app, t.sv2)
      .post(`/assignments/${ids.w2}/my-submission/submit`, { text: 'draft week' })
      .expect(404);
    await api(app, t.sv2)
      .post(`/assignments/${ids.w1}/my-submission/files`, {
        fileName: 'virus.exe',
        contentBase64: Buffer.from('MZ\x90\x00binary').toString('base64'),
      })
      .expect(422);
    const f = await api(app, t.sv2)
      .post(`/assignments/${ids.w1}/my-submission/files`, {
        fileName: 'Hồ sơ công ty.pdf',
        contentBase64: PDF,
      })
      .expect(201);
    expect(f.body.submission).toMatchObject({
      status: 'DRAFT',
      files: [{ contentType: 'application/pdf' }],
    });
    const s1 = await api(app, t.sv2)
      .post(`/assignments/${ids.w1}/my-submission/submit`, {
        text: 'Company profile v1',
        links: ['https://example.test/org-chart'],
      })
      .expect(201);
    expect(s1.body.submission).toMatchObject({
      status: 'SUBMITTED',
      version: 1,
      subjectType: 'TEAM',
      subjectId: ids.coA,
    });
    expect(s1.body.submission.evidence.company.products.map((p: { id: string }) => p.id)).toContain(
      ids.PA,
    );
    const s2 = await api(app, t.sv1)
      .post(`/assignments/${ids.w1}/my-submission/submit`, { text: 'Company profile v2' })
      .expect(201);
    ids.subA = s2.body.submission.id;
    expect(s2.body.submission.version).toBe(2);
    expect(s2.body.submission.contributorUids).toHaveLength(2);
    const detail = (await api(app, t.l1).get(`/submissions/${ids.subA}`).expect(200)).body;
    expect(
      detail.versions.map((v: { version: number; text: string }) => [v.version, v.text]),
    ).toEqual([
      [1, 'Company profile v1'],
      [2, 'Company profile v2'],
    ]);
    ids.filePath = detail.submission.files[0].path;
  });

  it('other teams and other classes cannot read the submission or its files', async () => {
    await api(app, t.sv6).get(`/submissions/${ids.subA}`).expect(404);
    await api(app, t.cc1).get(`/submissions/${ids.subA}`).expect(404);
    await api(app, t.l2).get(`/submissions/${ids.subA}`).expect(404);
    const path = encodeURIComponent(ids.filePath!);
    const file = await binary(
      api(app, t.l1).get(`/submissions/${ids.subA}/file?path=${path}`),
    ).expect(200);
    expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await api(app, t.sv6).get(`/submissions/${ids.subA}/file?path=${path}`).expect(404);
    const list = (await api(app, t.l1).get(`/assignments/${ids.w1}/submissions`).expect(200)).body;
    expect(list.rows).toHaveLength(2);
    expect(
      list.rows.find((r: { subjectId: string }) => r.subjectId === ids.coA).submission.version,
    ).toBe(2);
  });

  it('individual work is submitted per student', async () => {
    const r = await api(app, t.sv1)
      .post(`/assignments/${ids.w15}/my-submission/submit`, { text: 'My reflection' })
      .expect(201);
    expect(r.body.submission).toMatchObject({ subjectType: 'INDIVIDUAL', version: 1 });
    ids.subInd = r.body.submission.id;
  });
});

describe('Rubric grading stored with its rubric and evidence (T17)', () => {
  it('rubric defaults to the 10 spec criteria; weights must total 100%', async () => {
    const r = (await api(app, t.sv1).get(`/classes/${ids.c1}/rubric`).expect(200)).body;
    expect(r.rubric.criteria).toHaveLength(10);
    expect(
      r.rubric.criteria.reduce((s: number, c: { weightBps: number }) => s + c.weightBps, 0),
    ).toBe(10_000);
    ids.rubric = JSON.stringify(r.rubric);
    const bad = {
      name: 'Bad',
      criteria: r.rubric.criteria.map((c: object) => ({ ...c, weightBps: 500 })),
    };
    await api(app, t.l1).put(`/classes/${ids.c1}/rubric`, bad).expect(422);
    await api(app, t.sv1)
      .put(`/classes/${ids.c1}/rubric`, { name: r.rubric.name, criteria: r.rubric.criteria })
      .expect(403);
    const saved = await api(app, t.l1)
      .put(`/classes/${ids.c1}/rubric`, { name: 'ECOM rubric 2027', criteria: r.rubric.criteria })
      .expect(200);
    expect(saved.body.rubric.version).toBe(1);
  });

  it('validates scores against the assignment criteria and permissions', async () => {
    const ok = { scores: { strategy: 8, teamwork: 9 }, feedback: 'Clear structure.' };
    await api(app, t.sv1).put(`/submissions/${ids.subA}/grade`, ok).expect(403);
    await api(app, t.l2).put(`/submissions/${ids.subA}/grade`, ok).expect(403);
    await api(app, t.l1)
      .put(`/submissions/${ids.subA}/grade`, { scores: { strategy: 8 } })
      .expect(422);
    await api(app, t.l1)
      .put(`/submissions/${ids.subA}/grade`, { scores: { ...ok.scores, finance: 7 } })
      .expect(422);
    await api(app, t.l1)
      .put(`/submissions/${ids.subA}/grade`, {
        ...ok,
        members: [{ uid: 'someone-else', contributionPct: 50 }],
      })
      .expect(422);
  });

  it('saves team + individual grades with a frozen rubric, submission version and evidence', async () => {
    const roster = (
      await api(app, t.l1).get(`/assignments/${ids.w1}/submissions`).expect(200)
    ).body.rows.find((r: { subjectId: string }) => r.subjectId === ids.coA).members as {
      uid: string;
      studentId: string;
    }[];
    ids.sv5uid = roster.find((m) => m.studentId === 'P7SV5')!.uid;
    const g = await api(app, t.l1)
      .put(`/submissions/${ids.subA}/grade`, {
        scores: { strategy: 8, teamwork: 9 },
        feedback: 'Clear structure.',
        members: [{ uid: ids.sv5uid, contributionPct: 80, comment: 'Less involved' }],
      })
      .expect(200);
    // strategy 10% and teamwork 10% weights → (80 + 90) / 2
    expect(g.body).toMatchObject({
      total: 85,
      submissionVersion: 2,
      published: false,
      rubric: { version: 1 },
    });
    expect(g.body.rubric.criteria.map((c: { key: string }) => c.key)).toEqual([
      'strategy',
      'teamwork',
    ]);
    expect(g.body.evidence.company.products.length).toBeGreaterThan(0);
    expect(g.body.members.find((m: { uid: string }) => m.uid === ids.sv5uid).individualTotal).toBe(
      68,
    );
    expect(g.body.members).toHaveLength(5);
  });

  it('a later rubric change does not alter the saved grade', async () => {
    const r = JSON.parse(ids.rubric!) as { criteria: { key: string; weightBps: number }[] };
    const criteria = r.criteria.map((c) =>
      c.key === 'strategy'
        ? { ...c, weightBps: 1500 }
        : c.key === 'digitalMarketing'
          ? { ...c, weightBps: 1000 }
          : c,
    );
    expect(
      (
        await api(app, t.l1)
          .put(`/classes/${ids.c1}/rubric`, { name: 'ECOM rubric v2', criteria })
          .expect(200)
      ).body.rubric.version,
    ).toBe(2);
    const g = (await api(app, t.l1).get(`/submissions/${ids.subA}/grade`).expect(200)).body;
    expect(g).toMatchObject({ total: 85, rubric: { version: 1 } });
    expect(g.rubric.criteria.find((c: { key: string }) => c.key === 'strategy').weightBps).toBe(
      1000,
    );
  });

  it('students only see their grade after publication; graded work is then locked', async () => {
    await api(app, t.sv1).get(`/submissions/${ids.subA}/grade`).expect(404);
    expect((await api(app, t.sv1).get(`/classes/${ids.c1}/my-grades`).expect(200)).body).toEqual(
      [],
    );
    await api(app, t.sv1).post(`/assignments/${ids.w1}/publish-grades`).expect(403);
    expect(
      (await api(app, t.l1).post(`/assignments/${ids.w1}/publish-grades`).expect(201)).body
        .published,
    ).toBe(1);
    const mine = (await api(app, t.sv1).get(`/classes/${ids.c1}/my-grades`).expect(200)).body;
    expect(mine).toEqual([expect.objectContaining({ week: 1, total: 85, individualTotal: 85 })]);
    const g = (await api(app, t.sv1).get(`/submissions/${ids.subA}/grade`).expect(200)).body;
    expect(g.members).toHaveLength(1);
    const own = (await api(app, t.sv1).get(`/assignments/${ids.w1}/my-submission`).expect(200))
      .body;
    expect(own.grade.members).toHaveLength(1);
    expect(own.grade.members[0].contributionPct).toBe(100);
    await api(app, t.sv6).get(`/submissions/${ids.subA}/grade`).expect(404);
    await api(app, t.sv2)
      .post(`/assignments/${ids.w1}/my-submission/submit`, { text: 'late change' })
      .expect(409);
  });

  it('exports the grade book as CSV for the LMS', async () => {
    await api(app, t.l1)
      .put(`/submissions/${ids.subInd}/grade`, { scores: { teamwork: 7, compliance: 9 } })
      .expect(200);
    await api(app, t.sv1).get(`/classes/${ids.c1}/gradebook.csv`).expect(403);
    const res = await api(app, t.l1).get(`/classes/${ids.c1}/gradebook.csv`).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.text.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0]).toContain('W1 Found the company');
    const sv5 = lines.find((l) => l.startsWith('P7SV5,'))!;
    expect(sv5).toContain(',68,');
    const book = (await api(app, t.l1).get(`/classes/${ids.c1}/gradebook`).expect(200)).body;
    expect(
      book.rows.find((r: { studentId: string }) => r.studentId === 'P7SV1').average,
    ).toBeGreaterThan(0);
  });
});

describe('Leaderboard and activity', () => {
  it('is hidden from students until published, then shows only published criteria', async () => {
    await api(app, t.sv1).get(`/classes/${ids.c1}/leaderboard`).expect(403);
    const staff = (await api(app, t.l1).get(`/classes/${ids.c1}/leaderboard`).expect(200)).body;
    expect(staff.criteria).toHaveLength(8);
    expect(staff.rows).toHaveLength(2);
    expect(staff.rows[0].companyId).toBe(ids.coA); // listed product, published store, approved plan
    expect(staff.rows[0].scores.marketing).toBeGreaterThan(staff.rows[1].scores.marketing);
    await api(app, t.l1)
      .put(`/classes/${ids.c1}/simulation`, {
        initialCapitalMinor: 1_000_000,
        adBudgetMinor: 150_000,
        leaderboardVisible: true,
        publishedCriteria: ['revenue', 'marketing'],
      })
      .expect(200);
    const student = (await api(app, t.sv6).get(`/classes/${ids.c1}/leaderboard`).expect(200)).body;
    expect(student.criteria).toEqual(['revenue', 'marketing']);
    expect(Object.keys(student.rows[0].scores)).toEqual(['revenue', 'marketing']);
    await api(app, t.cc1).get(`/classes/${ids.c1}/leaderboard`).expect(403);
  });

  it('closing a round freezes the standings', async () => {
    await api(app, t.sv1).post(`/classes/${ids.c1}/leaderboard/close-round`).expect(403);
    expect(
      (await api(app, t.l1).post(`/classes/${ids.c1}/leaderboard/close-round`).expect(201)).body
        .round,
    ).toBe(1);
    const rounds = (await api(app, t.sv1).get(`/classes/${ids.c1}/leaderboard/rounds`).expect(200))
      .body;
    expect(rounds.map((r: { round: number }) => r.round)).toEqual([1]);
    expect(
      (await api(app, t.l1).get(`/classes/${ids.c1}/simulation`).expect(200)).body.config
        .currentRound,
    ).toBe(2);
  });

  it('activity overview is for teaching staff only', async () => {
    await api(app, t.sv1).get(`/classes/${ids.c1}/activity`).expect(403);
    const a = (await api(app, t.l1).get(`/classes/${ids.c1}/activity`).expect(200)).body;
    const s1 = a.students.find((s: { studentId: string }) => s.studentId === 'P7SV1');
    expect(s1.actions).toBeGreaterThan(0);
    expect(s1.submissions).toBeGreaterThan(0);
    expect(a.note).toMatch(/never used as the sole basis/);
  });
});
