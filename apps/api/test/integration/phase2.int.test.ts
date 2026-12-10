/**
 * Phase 2 acceptance tests: teams, training companies, business plan approval and stores.
 * Covers T02, T03 (company part), T04/T22 at company level, the CEO…CTO permission matrix
 * through the real API, self-formation, revocation cascade and class locking.
 */
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  activatedUser,
  adminAuth,
  api,
  createApp,
  csvBase64,
  makeSuperAdmin,
  resetEmulators,
} from './helpers.js';

let app: INestApplication;
const t: Record<string, string> = {};
const ids: Record<string, string> = {};
const uid: Record<string, string> = {};

const HEADER = ['Student ID', 'Full name', 'Email', 'Group', 'Company', 'Role'];
const POSITIONS = ['CEO', 'CMO', 'CSO', 'COO', 'CFO'];
// 1×1 transparent PNG
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const PLAN = {
  valueProposition: 'Premium Vietnamese drip coffee with traceable origin from Da Lat farms.',
  customerSegments: 'Japanese specialty cafés and online retailers of single-origin coffee.',
  channels: 'VGTrade B2B storefront, RFQ responses, trade fairs and importer partnerships.',
  customerRelationships: 'Dedicated account manager, samples and quarterly quality reports.',
  revenueStreams: 'Wholesale cartons (MOQ 100) and private-label contracts for retailers.',
  keyResources: 'Farm partnerships, roasting capacity, HACCP-ready packaging line.',
  keyActivities: 'Sourcing, roasting, packaging, export documentation and marketing.',
  keyPartners: 'Cooperatives in Lam Dong, freight forwarder, inspection agency.',
  costStructure: 'Green beans, roasting, packaging, logistics, marketing and certification.',
  exportPlan: 'Year 1: Japan via Tokyo importer under FOB Ho Chi Minh City; year 2: Singapore.',
};

async function importStudents(
  token: string | undefined,
  classId: string | undefined,
  rows: string[][],
) {
  const preview = await api(app, token)
    .post(`/classes/${classId}/students/import/preview`, {
      fileName: 's.csv',
      contentBase64: csvBase64([HEADER, ...rows]),
    })
    .expect(201);
  await api(app, token)
    .post(`/classes/${classId}/students/import/${preview.body.jobId}/commit`)
    .expect(201);
}

async function student(n: number) {
  const email = `p2sv${n}@student.example.test`;
  const r = await activatedUser(app, email);
  uid[`sv${n}`] = r.uid;
  t[`sv${n}`] = r.token;
  return r;
}

beforeAll(async () => {
  await resetEmulators();
  app = await createApp();
  t.sa = (await makeSuperAdmin(app, 'sa2@example.test')).token;
  const sa = api(app, t.sa);
  await sa
    .post('/universities', { name: 'University A', shortName: 'UA', slug: 'uni-a' })
    .expect(201);
  await sa
    .post('/memberships', {
      email: 'ua2@example.test',
      scopeType: 'UNIVERSITY',
      scopeId: 'uni-a',
      roles: ['UNIVERSITY_ADMIN'],
    })
    .expect(201);
  t.ua = (await activatedUser(app, 'ua2@example.test')).token;
  const ua = api(app, t.ua);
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
        code: 'C1',
        name: 'Class 1',
        semesterId: sem,
        courseId: course,
      })
      .expect(201)
  ).body.id;
  ids.c2 = (
    await ua
      .post('/universities/uni-a/classes', {
        code: 'C2',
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
        email: `${k}p2@example.test`,
        scopeType: 'CLASS',
        scopeId: c,
        roles: ['LECTURER'],
      })
      .expect(201);
    t[k] = (await activatedUser(app, `${k}p2@example.test`)).token;
  }
  // 300 students in 60 groups of 5 with positions
  const rows = Array.from({ length: 300 }, (_, i) => {
    const n = i + 1;
    const g = Math.ceil(n / 5);
    return [
      `P2SV${String(n).padStart(4, '0')}`,
      `Student ${n}`,
      `p2sv${n}@student.example.test`,
      `Group ${String(g).padStart(2, '0')}`,
      `Company ${g}`,
      POSITIONS[i % 5]!,
    ];
  });
  await importStudents(t.l1, ids.c1, rows);
}, 240_000);

afterAll(async () => {
  await app?.close();
});

describe('team formation (T02)', () => {
  it('builds 60 teams/companies from the import groups, with positions', async () => {
    const res = await api(app, t.l1).post(`/classes/${ids.c1}/teams/from-import`).expect(201);
    expect(res.body).toMatchObject({ teamsCreated: 60, membersAdded: 300, errors: [] });

    const teams = await api(app, t.l1).get(`/classes/${ids.c1}/teams`).expect(200);
    expect(teams.body).toHaveLength(60);
    expect(teams.body.every((x: { memberCount: number }) => x.memberCount === 5)).toBe(true);
    expect(new Set(teams.body.map((x: { companyId: string }) => x.companyId)).size).toBe(60);
    const first = teams.body.find((x: { name: string }) => x.name === 'Group 01');
    expect(first).toMatchObject({
      companyName: 'Company 1',
      companyStatus: 'DRAFT',
      planStatus: 'DRAFT',
      storeStatus: 'DRAFT',
      storeSlug: 'company-1',
    });
    ids.teamA = first.id;
    ids.coA = first.companyId;
    const second = teams.body.find((x: { name: string }) => x.name === 'Group 02');
    ids.teamB = second.id;
    ids.coB = second.companyId;
    ids.slugB = second.storeSlug;

    const detail = await api(app, t.l1).get(`/teams/${ids.teamA}`).expect(200);
    expect(detail.body.members.map((m: { positions: string[] }) => m.positions[0])).toEqual([
      'COMPANY_CEO',
      'COMPANY_CMO',
      'COMPANY_CSO',
      'COMPANY_COO',
      'COMPANY_CFO',
    ]);
  });

  it('is idempotent and never puts a student in two teams', async () => {
    const res = await api(app, t.l1).post(`/classes/${ids.c1}/teams/from-import`).expect(201);
    expect(res.body).toMatchObject({ teamsCreated: 0, membersAdded: 0 });
    const s6 = await adminAuth().getUserByEmail('p2sv6@student.example.test');
    const r = await api(app, t.l1)
      .post(`/teams/${ids.teamA}/members`, { userId: s6.uid })
      .expect(409);
    expect(r.body.error.message).toMatch(/already in another team/);
  });

  it('auto-splits remaining students and folds a too-small last group', async () => {
    const extra = Array.from({ length: 12 }, (_, i) => [
      `P2X${i + 1}`,
      `Extra ${i + 1}`,
      `p2x${i + 1}@student.example.test`,
      '',
      '',
      '',
    ]);
    await importStudents(t.l1, ids.c1, extra);
    const res = await api(app, t.l1)
      .post(`/classes/${ids.c1}/teams/auto-split`, { teamSize: 5 })
      .expect(201);
    expect(res.body).toMatchObject({ teamsCreated: 2, membersAdded: 12 });
    const teams = await api(app, t.l1).get(`/classes/${ids.c1}/teams`).expect(200);
    const auto = teams.body.filter((x: { name: string }) => x.name.startsWith('Team '));
    expect(auto.map((x: { memberCount: number }) => x.memberCount).sort()).toEqual([6, 6]);
  });

  it('students cannot form teams in a lecturer-formed class', async () => {
    await student(1);
    await api(app, t.sv1).post(`/classes/${ids.c1}/teams`, { name: 'Rogue team' }).expect(403);
    await api(app, t.sv1).post(`/classes/${ids.c1}/teams/auto-split`, {}).expect(403);
  });
});

describe('company access through the API (T03, T04, T22)', () => {
  beforeAll(async () => {
    for (const n of [2, 3, 4, 5, 6]) await student(n);
  });

  it('T03: a student sees their company and position', async () => {
    const res = await api(app, t.sv1).get('/me/memberships').expect(200);
    const company = res.body.memberships.find(
      (m: { scopeType: string }) => m.scopeType === 'COMPANY',
    );
    expect(company).toMatchObject({
      companyId: ids.coA,
      companyName: 'Company 1',
      classCode: 'C1',
    });
    expect(company.roles).toContain('COMPANY_CEO');
  });

  it('T04: a student cannot read or change another company', async () => {
    const s = api(app, t.sv1);
    await s.get(`/companies/${ids.coA}`).expect(200);
    await s.get(`/companies/${ids.coB}`).expect(403);
    await s.get(`/companies/${ids.coB}/plan`).expect(403);
    await s.get(`/teams/${ids.teamB}`).expect(403);
    await s.patch(`/companies/${ids.coB}`, { slogan: 'hacked' }).expect(403);
    await s.put(`/companies/${ids.coB}/store`, { template: 'modern' }).expect(403);
    await s
      .put(`/companies/${ids.coB}/members/${uid.sv6}/positions`, { positions: [] })
      .expect(403);
  });

  it('T22: scope ids in the body are ignored', async () => {
    const res = await api(app, t.sv1)
      .patch(`/companies/${ids.coA}`, {
        slogan: 'From Da Lat to the world',
        companyId: ids.coB,
        tenantId: 'uni-b',
        status: 'ACTIVE',
      })
      .expect(200);
    expect(res.body).toMatchObject({
      id: ids.coA,
      tenantId: 'uni-a',
      status: 'DRAFT',
      slogan: 'From Da Lat to the world',
    });
    const b = await api(app, t.l1).get(`/companies/${ids.coB}`).expect(200);
    expect(b.body.company.slogan).toBeUndefined();
  });
});

describe('position matrix, plan approval and store (spec 9.1, 11, 12)', () => {
  it('enforces who may edit profile, plan and store', async () => {
    // sv1 CEO, sv2 CMO, sv3 CSO, sv4 COO, sv5 CFO
    await api(app, t.sv2).patch(`/companies/${ids.coA}`, { slogan: 'x' }).expect(403); // CMO: no company.update
    await api(app, t.sv4).put(`/companies/${ids.coA}/plan`, { valueProposition: 'x' }).expect(403); // COO: no strategy
    await api(app, t.sv3).put(`/companies/${ids.coA}/store`, { template: 'modern' }).expect(403); // CSO: no store.design
    await api(app, t.sv2)
      .put(`/companies/${ids.coA}/store`, {
        template: 'modern',
        tagline: { en: 'Taste of Vietnam' },
      })
      .expect(200);
    await api(app, t.sv1)
      .patch(`/companies/${ids.coA}`, {
        name: 'Vietnam Global Coffee',
        industry: 'agri-coffee-tea',
        mainProducts: 'Drip coffee, roasted beans',
        targetMarkets: ['JP', 'JP', 'SG'],
      })
      .expect(200)
      .expect((r) => expect(r.body.targetMarkets).toEqual(['JP', 'SG']));
  });

  it('a plan cannot be submitted incomplete, and only by the CEO', async () => {
    const r = await api(app, t.sv1).post(`/companies/${ids.coA}/plan/submit`).expect(422);
    expect(r.body.error.details.missing).toEqual(['plan']);
    await api(app, t.sv2).put(`/companies/${ids.coA}/plan`, PLAN).expect(200); // CMO has strategy.manage
    await api(app, t.sv2).post(`/companies/${ids.coA}/plan/submit`).expect(403);
    const ok = await api(app, t.sv1).post(`/companies/${ids.coA}/plan/submit`).expect(201);
    expect(ok.body.company.status).toBe('PLAN_SUBMITTED');
    await api(app, t.sv2)
      .put(`/companies/${ids.coA}/plan`, { exportPlan: 'changed after submission' })
      .expect(409);
  });

  it('the store cannot be published before approval; only the class lecturer approves', async () => {
    await api(app, t.sv2).post(`/companies/${ids.coA}/store/publish`).expect(409);
    await api(app, t.l2).post(`/companies/${ids.coA}/plan/approve`, {}).expect(403);
    await api(app, t.sv1).post(`/companies/${ids.coA}/plan/approve`, {}).expect(403);
    const res = await api(app, t.l1)
      .post(`/companies/${ids.coA}/plan/approve`, { comment: 'Good market focus' })
      .expect(201);
    expect(res.body.company.status).toBe('ACTIVE');
    expect(res.body.steps.find((s: { key: string }) => s.key === 'approved').done).toBe(true);
    await api(app, t.sv2).post(`/companies/${ids.coA}/store/publish`).expect(201);
  });

  it('a published store is visible to signed-in users without internal data; drafts only to members', async () => {
    const res = await api(app, t.sv6).get('/public/stores/company-1').expect(200);
    expect(res.body.preview).toBe(false);
    expect(res.body.company).toMatchObject({
      name: 'Vietnam Global Coffee',
      verificationStatus: 'SIMULATED',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/valueProposition|memberships|joinCode/);
    await api(app).get('/public/stores/company-1').expect(401);
    await api(app, t.sv1).get(`/public/stores/${ids.slugB}`).expect(404); // draft of another company
    const preview = await api(app, t.sv6).get(`/public/stores/${ids.slugB}`).expect(200); // own draft
    expect(preview.body.preview).toBe(true);
  });

  it('store addresses are unique', async () => {
    // sv6 is the CEO of company B (position from the import)
    const r = await api(app, t.sv6)
      .put(`/companies/${ids.coB}/store`, { slug: 'company-1' })
      .expect(409);
    expect(r.body.error.code).toBe('CONFLICT');
  });

  it('CEO assigns positions but must keep a CEO; others cannot', async () => {
    await api(app, t.sv1)
      .put(`/companies/${ids.coA}/members/${uid.sv4}/positions`, {
        positions: ['COMPANY_COO', 'COMPANY_CTO'],
      })
      .expect(200);
    await api(app, t.sv2)
      .put(`/companies/${ids.coA}/members/${uid.sv4}/positions`, { positions: [] })
      .expect(403);
    const r = await api(app, t.sv1)
      .put(`/companies/${ids.coA}/members/${uid.sv1}/positions`, { positions: ['COMPANY_CMO'] })
      .expect(409);
    expect(r.body.error.message).toMatch(/at least one CEO/);
    await api(app, t.sv4).put(`/companies/${ids.coA}/store`, { template: 'heritage' }).expect(200); // CTO now
  });

  it('lecturer adjusts fine-grained permissions; the CEO cannot', async () => {
    await api(app, t.sv1)
      .put(`/companies/${ids.coA}/members/${uid.sv2}/permissions`, {
        revokedPermissions: ['store.design'],
      })
      .expect(403);
    await api(app, t.l1)
      .put(`/companies/${ids.coA}/members/${uid.sv2}/permissions`, {
        revokedPermissions: ['store.design'],
      })
      .expect(200);
    await api(app, t.sv2).put(`/companies/${ids.coA}/store`, { template: 'classic' }).expect(403);
    await api(app, t.l1)
      .put(`/companies/${ids.coA}/members/${uid.sv5}/permissions`, {
        grantedPermissions: ['store.design'],
      })
      .expect(200);
    await api(app, t.sv5).put(`/companies/${ids.coA}/store`, { template: 'classic' }).expect(200);
  });

  it('uploads validated images only', async () => {
    const res = await api(app, t.sv1)
      .post(`/companies/${ids.coA}/assets`, { kind: 'logo', contentBase64: PNG })
      .expect(201);
    const img = await fetch(res.body.url);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toMatch(/image\/png/);
    const fake = Buffer.from('<script>alert(1)</script>').toString('base64');
    await api(app, t.sv1)
      .post(`/companies/${ids.coA}/assets`, { kind: 'banner', contentBase64: fake })
      .expect(422);
  });
});

describe('self-formation (SELF mode)', () => {
  it('students create and join teams with a join code, within capacity', async () => {
    await api(app, t.l2)
      .patch(`/classes/${ids.c2}/settings`, {
        teamFormation: 'SELF',
        teamSizeMin: 1,
        teamSizeMax: 2,
      })
      .expect(200);
    await api(app, t.l1)
      .patch(`/classes/${ids.c2}/settings`, { teamFormation: 'LECTURER' })
      .expect(403);
    const rows = [1, 2, 3].map((n) => [
      `P2S${n}`,
      `Self ${n}`,
      `p2self${n}@student.example.test`,
      '',
      '',
      '',
    ]);
    await importStudents(t.l2, ids.c2, rows);
    const s1 = await activatedUser(app, 'p2self1@student.example.test');
    const s2 = await activatedUser(app, 'p2self2@student.example.test');
    const s3 = await activatedUser(app, 'p2self3@student.example.test');

    const created = await api(app, s1.token)
      .post(`/classes/${ids.c2}/teams`, { name: 'Lotus', companyName: 'Lotus Natural Cosmetics' })
      .expect(201);
    await api(app, s1.token).post(`/classes/${ids.c2}/teams`, { name: 'Second' }).expect(409);
    const list = await api(app, s2.token).get(`/classes/${ids.c2}/teams`).expect(200);
    expect(list.body[0].joinCode).toBeUndefined(); // codes are not shown to outsiders
    const mine = await api(app, s1.token).get(`/classes/${ids.c2}/teams`).expect(200);
    const code = mine.body[0].joinCode as string;

    await api(app, s2.token)
      .post(`/classes/${ids.c2}/teams/join`, { joinCode: 'ZZZZZZ' })
      .expect(404);
    await api(app, s2.token)
      .post(`/classes/${ids.c2}/teams/join`, { joinCode: code.toLowerCase() })
      .expect(201);
    const full = await api(app, s3.token)
      .post(`/classes/${ids.c2}/teams/join`, { joinCode: code })
      .expect(409);
    expect(full.body.error.message).toMatch(/full/);

    const detail = await api(app, s1.token).get(`/companies/${created.body.companyId}`).expect(200);
    expect(
      detail.body.members.find((m: { userId: string }) => m.userId === s1.uid).positions,
    ).toEqual(['COMPANY_CEO']);
    // C1 students cannot join C2 teams
    await api(app, t.sv1).post(`/classes/${ids.c2}/teams/join`, { joinCode: code }).expect(403);
  });
});

describe('revocation cascade and class lock (T18)', () => {
  it('removing a student from the class removes them from their company', async () => {
    const id = `class-${ids.c1}-${uid.sv5}`;
    await api(app, t.l1).delete(`/memberships/${id}`).expect(200);
    await api(app, t.sv5).get(`/companies/${ids.coA}`).expect(403);
    const team = await api(app, t.l1).get(`/teams/${ids.teamA}`).expect(200);
    expect(team.body.memberCount).toBe(4);
  });

  it('a locked class is read-only', async () => {
    await api(app, t.l1).patch(`/classes/${ids.c1}/status`, { status: 'LOCKED' }).expect(200);
    await api(app, t.sv1).patch(`/companies/${ids.coA}`, { slogan: 'late edit' }).expect(409);
    await api(app, t.sv1).get(`/companies/${ids.coA}`).expect(200);
    await api(app, t.l1).patch(`/classes/${ids.c1}/status`, { status: 'ACTIVE' }).expect(200);
  });

  it('audits the founding workflow', async () => {
    const res = await api(app, t.ua).get('/admin/audit-logs?tenantId=uni-a&limit=200').expect(200);
    const actions = new Set(res.body.map((e: { action: string }) => e.action));
    for (const a of [
      'teams.formed_from_import',
      'company.plan_submitted',
      'company.plan_approved',
      'store.published',
      'company.permissions_adjusted',
    ]) {
      expect(actions).toContain(a);
    }
  });
});
