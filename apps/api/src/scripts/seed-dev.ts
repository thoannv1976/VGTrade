/**
 * Seed the LOCAL Firebase emulators with a demo university, class and 30 students.
 * Runs the real API in-process and goes through the same endpoints the web app uses.
 *
 * Usage (emulators must be running: `pnpm emulators`):   pnpm seed:dev
 * Passwords are random and written to ./demo-accounts.local.txt (git-ignored).
 */
import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9098';
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8085';
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID ?? 'demo-vgtrade';
if (!PROJECT_ID.startsWith('demo-')) {
  console.error('Refusing to seed: seed-dev only runs against a demo-* emulator project.');
  process.exit(1);
}

const { NestFactory } = await import('@nestjs/core');
const { getAuth } = await import('firebase-admin/auth');
const { getApps, initializeApp } = await import('firebase-admin/app');
const { AppModule } = await import('../app.module.js');
const { configureApp } = await import('../app.factory.js');
const { loadEnv } = await import('../config/env.js');

const env = loadEnv({
  ...process.env,
  FIREBASE_PROJECT_ID: PROJECT_ID,
  RATE_LIMIT_PER_MINUTE: '100000',
});
const app = configureApp(
  await NestFactory.create(AppModule.register(env), { logger: ['error', 'warn'] }),
  env,
);
await app.listen(0, '127.0.0.1');
const base = `${(await app.getUrl()).replace('[::1]', '127.0.0.1')}/api/v1`;
const auth = getAuth(getApps()[0] ?? initializeApp({ projectId: PROJECT_ID }));
const credentials: string[] = [];

const password = () => `Vg-${randomBytes(9).toString('base64url')}`;

async function signIn(email: string, pwd: string): Promise<string> {
  const res = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: pwd, returnSecureToken: true }),
    },
  );
  const body = (await res.json()) as { idToken?: string; error?: { message: string } };
  if (!body.idToken) throw new Error(`sign-in failed for ${email}: ${body.error?.message}`);
  return body.idToken;
}

async function call<T = Record<string, unknown>>(
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json()) as T & { error?: { message: string } };
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${json.error?.message}`);
  return json;
}

/** Make sure an account can sign in, then activate it through the API. */
async function account(email: string, name: string, role: string): Promise<string> {
  const pwd = password();
  const existing = await auth.getUserByEmail(email).catch(() => null);
  if (existing)
    await auth.updateUser(existing.uid, { password: pwd, emailVerified: true, disabled: false });
  else await auth.createUser({ email, password: pwd, displayName: name, emailVerified: true });
  credentials.push(`${role.padEnd(28)} ${email.padEnd(32)} ${pwd}`);
  const token = await signIn(email, pwd);
  await call(token, 'POST', '/me/activate');
  return signIn(email, pwd);
}

async function ignoreConflict<T>(p: Promise<T>): Promise<T | undefined> {
  try {
    return await p;
  } catch (err) {
    if (/→ 409/.test((err as Error).message)) return undefined;
    throw err;
  }
}

try {
  // 1. platform super admin
  const saEmail = 'admin@example.test';
  const sa0 = await auth
    .getUserByEmail(saEmail)
    .catch(() =>
      auth.createUser({ email: saEmail, emailVerified: true, displayName: 'Super Admin' }),
    );
  await auth.setCustomUserClaims(sa0.uid, { platformRoles: ['SUPER_ADMIN'] });
  const sa = await account(saEmail, 'Super Admin', 'Super Admin');
  await call(sa, 'POST', '/admin/catalog/bootstrap'); // default categories & markets

  // 2. university + its admin
  const tenantId = 'demo-university';
  await ignoreConflict(
    call(sa, 'POST', '/universities', {
      name: 'University A (Demo)',
      shortName: 'UNI-A',
      slug: tenantId,
      country: 'VN',
    }),
  );
  await call(sa, 'POST', '/memberships', {
    email: 'university@example.test',
    fullName: 'University Admin',
    scopeType: 'UNIVERSITY',
    scopeId: tenantId,
    roles: ['UNIVERSITY_ADMIN'],
  });
  const ua = await account('university@example.test', 'University Admin', 'University Admin');

  // 3. structure
  const fac = await call<{ id: string }>(ua, 'POST', `/universities/${tenantId}/faculties`, {
    name: 'Kinh tế và Kinh doanh quốc tế',
    code: 'KTKDQT',
  });
  const sem = await call<{ id: string }>(ua, 'POST', `/universities/${tenantId}/semesters`, {
    code: '2026-HK2',
    name: 'Học kỳ 2, 2026–2027',
    startDate: '2027-01-04',
    endDate: '2027-05-29',
  });
  const course = await call<{ id: string }>(ua, 'POST', `/universities/${tenantId}/courses`, {
    code: 'ECOM301',
    name: 'Cross-border E-commerce',
    facultyId: fac.id,
  });
  const code = `ECOM2027-${randomBytes(2).toString('hex').toUpperCase()}`;
  const cls = await call<{ id: string }>(ua, 'POST', `/universities/${tenantId}/classes`, {
    code,
    name: 'Thương mại điện tử xuyên biên giới – Lớp demo',
    semesterId: sem.id,
    courseId: course.id,
  });

  // 4. lecturer
  await call(ua, 'POST', '/memberships', {
    email: 'lecturer@example.test',
    fullName: 'Giảng viên Demo',
    scopeType: 'CLASS',
    scopeId: cls.id,
    roles: ['LECTURER'],
  });
  const lecturer = await account('lecturer@example.test', 'Giảng viên Demo', 'Lecturer');

  // 5. 30 students via the real import (6 companies × 5 members)
  const companies = [
    'Vietnam Global Coffee',
    'Mekong Tropical Foods',
    'Viet Bamboo Export',
    'Lotus Natural Cosmetics',
    'Hanoi Ceramics Global',
    'Vietnam Organic Tea',
  ];
  const roles = ['CEO', 'CMO', 'CFO', 'COO', 'CSO'];
  const rows = ['Student ID,Full name,Email,Class ID,Group,Company,Role'];
  for (let i = 1; i <= 30; i++) {
    const g = Math.ceil(i / 5);
    rows.push(
      `K65SV${String(i).padStart(3, '0')},Sinh viên ${String(i).padStart(3, '0')},student${String(i).padStart(3, '0')}@example.test,${code},Group ${String(g).padStart(2, '0')},${companies[g - 1]},${roles[(i - 1) % 5]}`,
    );
  }
  const preview = await call<{ jobId: string; summary: object }>(
    lecturer,
    'POST',
    `/classes/${cls.id}/students/import/preview`,
    {
      fileName: 'demo.csv',
      contentBase64: Buffer.from(rows.join('\n')).toString('base64'),
    },
  );
  const commit = await call<{ summary: object }>(
    lecturer,
    'POST',
    `/classes/${cls.id}/students/import/${preview.jobId}/commit`,
  );

  // 6. three students ready to sign in (CEO, CMO, CFO of Vietnam Global Coffee)
  const tokens: Record<string, string> = {};
  for (const [n, r] of [
    ['001', 'CEO'],
    ['002', 'CMO'],
    ['003', 'CFO'],
  ] as const) {
    tokens[r] = await account(`student${n}@example.test`, `Sinh viên ${n}`, `Student – ${r}`);
  }
  const ceo = tokens.CEO!;
  const cmo = tokens.CMO!;

  // 7. teams & companies from the import groups (phase 2)
  const formed = await call<{ teamsCreated: number }>(
    lecturer,
    'POST',
    `/classes/${cls.id}/teams/from-import`,
  );
  const mine = await call<{ memberships: { scopeType: string; companyId: string | null }[] }>(
    ceo,
    'GET',
    '/me/memberships',
  );
  const companyId = mine.memberships.find((m) => m.scopeType === 'COMPANY')!.companyId!;

  // 8. Vietnam Global Coffee completes founding steps 2–6 and submits its plan;
  //    the lecturer approves it during the review session.
  await call(ceo, 'PATCH', `/companies/${companyId}`, {
    nameVi: 'Công ty Cà phê Toàn cầu Việt Nam (mô phỏng)',
    slogan: 'From Vietnamese highlands to your cup',
    industry: 'agri-coffee-tea',
    mainProducts: 'Drip-bag coffee, roasted Robusta & Arabica beans, coffee gift sets',
    introduction:
      'A student training company exporting premium Vietnamese coffee from Lam Dong and Dak Lak to Asian markets.',
    vision: 'Make Vietnamese specialty coffee a daily choice in Japanese and Singaporean homes.',
    mission: 'Source traceable beans, roast fresh and deliver reliable export quality.',
    coreValues: 'Quality · Traceability · Fair partnership',
    address: 'Ho Chi Minh City, Vietnam (simulated)',
    contactEmail: 'sales@vgc.example.test',
    productionCapacity: '20,000 drip bags per month (simulated)',
    targetMarkets: ['JP', 'SG'],
    certifications: ['HACCP (declared)', 'Organic in progress (declared)'],
    tradePolicies:
      'MOQ 100 boxes · FOB Ho Chi Minh City · 30% deposit, 70% before shipment · samples available.',
  });
  await call(cmo, 'PUT', `/companies/${companyId}/plan`, {
    valueProposition:
      'Traceable single-origin Vietnamese coffee in convenient drip bags for busy professionals.',
    customerSegments: 'Specialty coffee importers and online retailers in Japan and Singapore.',
    channels: 'VGTrade storefront, RFQ responses, importer partnerships and trade fairs.',
    customerRelationships: 'Account manager per importer, free samples, quarterly quality reports.',
    revenueStreams: 'Wholesale cartons (MOQ 100) and private-label contracts for retailers.',
    keyResources: 'Farm cooperatives, roasting partner, packaging line and brand assets.',
    keyActivities: 'Sourcing, roasting, packaging, export documents and digital marketing.',
    keyPartners: 'Lam Dong cooperatives, freight forwarder, inspection and certification bodies.',
    costStructure: 'Green beans, roasting, packaging, logistics, marketing and certification fees.',
    exportPlan:
      'Q1: samples to 5 Tokyo importers (FOB HCMC). Q2: first container to Japan. Q3: Singapore retail launch.',
  });
  await call(cmo, 'PUT', `/companies/${companyId}/store`, {
    template: 'modern',
    theme: { primaryColor: '#4a2c1a', accentColor: '#c8102e' },
    tagline: {
      en: 'Premium Vietnamese coffee for the world',
      vi: 'Cà phê Việt cao cấp cho thế giới',
    },
  });
  await call(ceo, 'POST', `/companies/${companyId}/plan/submit`);

  // 9. phase 3: catalogue, one product waiting for approval, one draft, stock with lots (FEFO)
  const drip = await call<{ id: string }>(ceo, 'POST', `/companies/${companyId}/products`, {
    sku: 'VGC-DRIP-001',
    name: { en: 'Vietnamese Premium Drip Coffee', vi: 'Cà phê túi lọc cao cấp' },
    description: {
      en: 'Single-origin Robusta & Arabica blend from Lam Dong, packed in convenient drip bags. Roasted weekly, nitrogen-flushed.',
      vi: 'Cà phê túi lọc phối trộn Robusta & Arabica Lâm Đồng, rang mỗi tuần, đóng gói nitơ.',
    },
    brand: 'VGC',
    categoryId: 'coffee',
    unit: 'box',
    currency: 'USD',
    retailPriceMinor: 1200,
    wholesaleTiers: [
      { minQty: 20, unitPriceMinor: 1000 },
      { minQty: 100, unitPriceMinor: 800 },
      { minQty: 500, unitPriceMinor: 650 },
      { minQty: 1000, unitPriceMinor: 550 },
    ],
    moq: 20,
    samplePriceMinor: 500,
    hsCode: '0901.21',
    weightGrams: 250,
    leadTimeDays: 14,
    originRegion: 'Lam Dong',
    allowedMarkets: ['JP', 'SG'],
    incoterms: ['FOB', 'CIF'],
    certifications: ['HACCP (declared)'],
    variants: [
      { sku: 'VGC-DRIP-001-10', options: { pack: '10 bags' } },
      { sku: 'VGC-DRIP-001-20', options: { pack: '20 bags' }, retailPriceMinor: 2200 },
    ],
  });
  await call(ceo, 'PUT', `/products/${drip.id}/cost`, { costPriceMinor: 420 });
  await call(ceo, 'POST', `/products/${drip.id}/submit`);
  await call(ceo, 'POST', `/companies/${companyId}/products`, {
    sku: 'VGC-BEAN-500',
    name: { en: 'Roasted Robusta Beans 500 g', vi: 'Cà phê Robusta rang hạt 500 g' },
    description: { en: 'Medium-dark roasted Robusta beans from Dak Lak.' },
    categoryId: 'coffee',
    unit: 'bag',
    currency: 'USD',
    retailPriceMinor: 900,
    moq: 50,
    allowedMarkets: ['JP'],
  });
  const wh = `${companyId}-main`;
  await fetch(`${base}/companies/${companyId}/warehouses`, {
    headers: { authorization: `Bearer ${ceo}` },
  });
  for (const [lot, qty, mfg, exp] of [
    ['LOT-2611-A', 300, '2026-11-01', '2027-05-01'],
    ['LOT-2612-B', 200, '2026-12-01', '2027-06-01'],
  ] as const) {
    const res = await fetch(`${base}/companies/${companyId}/inventory/transactions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${ceo}`,
        'idempotency-key': `seed-${lot}`,
      },
      body: JSON.stringify({
        type: 'RECEIPT',
        warehouseId: wh,
        sku: 'VGC-DRIP-001',
        quantity: qty,
        lotNumber: lot,
        mfgDate: mfg,
        expiryDate: exp,
      }),
    });
    if (!res.ok) throw new Error(`inventory receipt failed: ${res.status} ${await res.text()}`);
  }

  const file = resolve(process.cwd(), '../../demo-accounts.local.txt');
  writeFileSync(
    file,
    [
      `# VGTrade demo accounts – LOCAL EMULATOR ONLY (${new Date().toISOString()})`,
      `# Class ${code} (${cls.id}) – import: ${JSON.stringify(commit.summary)} – teams: ${formed.teamsCreated}`,
      '# Vietnam Global Coffee (student001–005) has submitted its plan and product VGC-DRIP-001 – sign in as the lecturer to approve both.',
      '# Other imported students (student004…030) activate via /activate (emails appear in the Auth emulator).',
      ...credentials,
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  console.warn(
    `Seed complete. Class ${code}. Import ${JSON.stringify(commit.summary)}. Credentials → ${file}`,
  );
} finally {
  await app.close();
}
