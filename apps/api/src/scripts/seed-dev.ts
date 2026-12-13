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
  await NestFactory.create(AppModule.register(env), { logger: ['error', 'warn'], rawBody: true }),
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

  // 10. phase 4: three more companies are active and selling, so the marketplace has content
  const teams = await call<{ name: string; companyId: string }[]>(
    lecturer,
    'GET',
    `/classes/${cls.id}/teams`,
  );
  const companyOf = (group: string) => teams.find((x) => x.name === group)!.companyId;
  const PLAN_TEXT = (topic: string) =>
    Object.fromEntries(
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
      ].map((k) => [
        k,
        `${topic}: ${k} prepared by the student team for the export business plan (simulated).`,
      ]),
    );
  const launches: {
    group: string;
    ceo: string;
    industry: string;
    markets: string[];
    products: Record<string, unknown>[];
  }[] = [
    {
      group: 'Group 02',
      ceo: '006',
      industry: 'processed-food',
      markets: ['US', 'SG'],
      products: [
        {
          sku: 'MTF-MANGO-200',
          name: { en: 'Soft Dried Mango 200 g', vi: 'Xoài sấy dẻo 200 g' },
          categoryId: 'dried-fruit',
          unit: 'pack',
          currency: 'USD',
          retailPriceMinor: 450,
          moq: 200,
          wholesaleTiers: [
            { minQty: 500, unitPriceMinor: 320 },
            { minQty: 2000, unitPriceMinor: 280 },
          ],
          allowedMarkets: ['US', 'SG'],
          incoterms: ['FOB', 'CIF'],
          certifications: ['HACCP (declared)'],
          hsCode: '0813.40',
        },
        {
          sku: 'MTF-JACK-250',
          name: { en: 'Vacuum-fried Jackfruit Chips', vi: 'Mít sấy giòn' },
          categoryId: 'snacks',
          unit: 'bag',
          currency: 'USD',
          retailPriceMinor: 380,
          moq: 300,
          wholesaleTiers: [{ minQty: 1000, unitPriceMinor: 260 }],
          allowedMarkets: ['US'],
          incoterms: ['FOB'],
        },
        {
          sku: 'MTF-COCO-CHIP',
          name: { en: 'Toasted Coconut Chips', vi: 'Dừa sấy giòn' },
          categoryId: 'coconut-products',
          unit: 'bag',
          currency: 'SGD',
          retailPriceMinor: 520,
          moq: 100,
          allowedMarkets: ['SG'],
          incoterms: ['CIF'],
        },
      ],
    },
    {
      group: 'Group 03',
      ceo: '011',
      industry: 'handicrafts',
      markets: ['DE', 'EU'],
      products: [
        {
          sku: 'VBE-TRAY-L',
          name: { en: 'Woven Bamboo Serving Tray', vi: 'Khay tre đan' },
          categoryId: 'bamboo-rattan',
          unit: 'piece',
          currency: 'EUR',
          retailPriceMinor: 1290,
          moq: 50,
          wholesaleTiers: [
            { minQty: 200, unitPriceMinor: 890 },
            { minQty: 1000, unitPriceMinor: 690 },
          ],
          allowedMarkets: ['DE', 'EU', 'FR'],
          incoterms: ['FOB', 'DAP'],
          preorder: true,
        },
        {
          sku: 'VBE-BASKET-M',
          name: { en: 'Rattan Storage Basket', vi: 'Giỏ mây đựng đồ' },
          categoryId: 'bamboo-rattan',
          unit: 'piece',
          currency: 'EUR',
          retailPriceMinor: 1590,
          moq: 30,
          allowedMarkets: ['DE', 'EU'],
          incoterms: ['FOB'],
          preorder: true,
        },
        {
          sku: 'VBE-STRAW-100',
          name: { en: 'Reusable Bamboo Straws (100)', vi: 'Ống hút tre (100 cái)' },
          categoryId: 'reusable-products',
          unit: 'box',
          currency: 'USD',
          retailPriceMinor: 900,
          moq: 100,
          wholesaleTiers: [{ minQty: 500, unitPriceMinor: 650 }],
          allowedMarkets: ['US', 'EU', 'AU'],
          incoterms: ['FOB'],
          certifications: ['FSC bamboo (declared)'],
        },
      ],
    },
    {
      group: 'Group 05',
      ceo: '021',
      industry: 'ceramics',
      markets: ['JP'],
      products: [
        {
          sku: 'HCG-BOWL-SET',
          name: { en: 'Bat Trang Hand-painted Bowl Set', vi: 'Bộ bát gốm Bát Tràng vẽ tay' },
          categoryId: 'tableware',
          unit: 'set',
          currency: 'JPY',
          retailPriceMinor: 4800,
          moq: 20,
          wholesaleTiers: [{ minQty: 100, unitPriceMinor: 3600 }],
          allowedMarkets: ['JP'],
          incoterms: ['CIF'],
        },
        {
          sku: 'HCG-VASE-30',
          name: { en: 'Celadon Vase 30 cm', vi: 'Bình gốm men ngọc 30 cm' },
          categoryId: 'decor-ceramics',
          unit: 'piece',
          currency: 'USD',
          retailPriceMinor: 3500,
          moq: 10,
          allowedMarkets: ['JP', 'US'],
          incoterms: ['FOB'],
          preorder: true,
        },
      ],
    },
  ];
  const ceoTokens: Record<string, string> = {};
  for (const l of launches) {
    const token = await account(
      `student${l.ceo}@example.test`,
      `Sinh viên ${l.ceo}`,
      `Student – CEO ${l.group}`,
    );
    const co = companyOf(l.group);
    ceoTokens[l.group] = token;
    await call(token, 'PATCH', `/companies/${co}`, {
      industry: l.industry,
      mainProducts: l.products.map((x) => (x.name as { en: string }).en).join(', '),
      targetMarkets: l.markets,
      introduction: `Student training company (${l.group}) exporting Vietnamese products.`,
    });
    await call(token, 'PUT', `/companies/${co}/plan`, PLAN_TEXT(l.group));
    await call(token, 'POST', `/companies/${co}/plan/submit`);
    await call(lecturer, 'POST', `/companies/${co}/plan/approve`, {
      comment: 'Approved for the demo marketplace.',
    });
    await call(token, 'POST', `/companies/${co}/store/publish`);
    for (const prod of l.products) {
      const created = await call<{ id: string }>(token, 'POST', `/companies/${co}/products`, {
        description: {
          en: `${(prod.name as { en: string }).en} – export-quality Vietnamese product from a student training company (simulated).`,
        },
        ...prod,
      });
      await call(token, 'POST', `/products/${created.id}/submit`);
      await call(lecturer, 'POST', `/products/${created.id}/approve`, {});
      if (!prod.preorder) {
        const res = await fetch(`${base}/companies/${co}/inventory/transactions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
            'idempotency-key': `seed-${prod.sku as string}`,
          },
          body: JSON.stringify({
            type: 'RECEIPT',
            warehouseId: `${co}-main`,
            sku: prod.sku,
            quantity: 1000,
            lotNumber: `LOT-${prod.sku as string}`,
            mfgDate: '2026-11-15',
            expiryDate: '2027-11-15',
          }),
        });
        if (!res.ok) throw new Error(`receipt failed: ${res.status} ${await res.text()}`);
      }
      await call(token, 'POST', `/products/${created.id}/publish`);
    }
  }

  // 11. phase 5: an international buyer with one paid order waiting for the seller (Mekong Tropical Foods)
  const buyer = await account('buyer@example.test', 'Demo International Buyer', 'Buyer (B2C)');
  const found = await call<{ items: { id: string }[] }>(
    buyer,
    'GET',
    '/public/products?q=MTF-MANGO-200',
  );
  await call(buyer, 'POST', '/cart/items', { productId: found.items[0]!.id, quantity: 50 });
  const chkRes = await fetch(`${base}/checkout`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${buyer}`,
      'idempotency-key': 'seed-checkout-0001',
    },
    body: JSON.stringify({
      address: {
        fullName: 'Demo Buyer',
        line1: '1 Market Street',
        city: 'San Francisco',
        postalCode: '94105',
        country: 'US',
        phone: '+1 415 555 0100',
        email: 'buyer@example.test',
      },
      shippingMethod: 'EXPRESS',
      paymentMethod: 'SIMULATED_CARD',
      paymentCurrency: 'USD',
    }),
  });
  if (!chkRes.ok) throw new Error(`seed checkout failed: ${chkRes.status} ${await chkRes.text()}`);
  const chk = (await chkRes.json()) as { payment: { id: string } };
  await call(buyer, 'POST', `/payments/${chk.payment.id}/simulate`, { outcome: 'SUCCESS' });

  // 12. phase 6: a private-label RFQ answered by Mekong Tropical Foods, a counter-offer and a chat
  const mtf = companyOf('Group 02');
  const mtfCeo = ceoTokens['Group 02']!;
  const rfq = await call<{ rfq: { id: string } }>(buyer, 'POST', '/rfqs', {
    type: 'PRIVATE_LABEL',
    productName: 'Soft dried mango, private label 100 g bags',
    categoryId: 'dried-fruit',
    quantity: 5000,
    unit: 'bag',
    specifications:
      'Soft dried mango, no added sulphites, 100 g stand-up pouch with our brand, 12-month shelf life.',
    qualityRequirements: 'Moisture 16–20%, HACCP certified factory.',
    targetPrice: { amountMinor: 150, currency: 'USD' },
    destinationCountry: 'US',
    destinationPort: 'Los Angeles',
    shippingMode: 'SEA_LCL',
    preferredIncoterm: 'CIF',
    certificationsRequired: ['HACCP'],
    oem: { customLogo: true, customPackaging: true, customFormula: false },
    validDays: 30,
  });
  const quoteId = `${rfq.rfq.id}-${mtf}`;
  await call(mtfCeo, 'PUT', `/rfqs/${rfq.rfq.id}/quotations/${mtf}`, {
    currency: 'USD',
    items: [
      {
        description: 'Soft dried mango 100 g, private-label pouch',
        quantity: 5000,
        unit: 'bag',
        unitPriceMinor: 175,
      },
    ],
    freightMinor: 65_000,
    insuranceMinor: 0,
    developmentCostMinor: 30_000,
    incoterm: 'CIF',
    namedPlace: 'Los Angeles',
    validUntil: new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10),
    paymentTerms: 'TT_30_70',
    leadTimeDays: 35,
    sample: { available: true, priceMinor: 400, quantity: 3 },
    terms: 'Pouch artwork supplied by the buyer. Price includes printing plates.',
  });
  await call(mtfCeo, 'POST', `/quotations/${quoteId}/send`);
  await call(buyer, 'POST', `/quotations/${quoteId}/counter`, {
    message: 'Could you include insurance and reach 1.60 USD per bag?',
    targetUnitPriceMinor: 160,
  });
  const conv = await call<{ conversation: { id: string } }>(buyer, 'POST', '/conversations', {
    companyId: mtf,
    rfqId: rfq.rfq.id,
    message: 'Hello, can you share photos of your private-label pouches?',
  });
  await call(mtfCeo, 'POST', `/conversations/${conv.conversation.id}/messages`, {
    text: 'Sure – we will send them with the revised quotation this week.',
  });

  // 13. phase 7: Education Center – 15-week plan, simulation, a scenario, a graded submission
  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  await call(lecturer, 'POST', `/classes/${cls.id}/assignments/apply-plan`, {
    startDate: monday.toISOString().slice(0, 10),
  });
  const plan = await call<{ items: { id: string; week: number }[] }>(
    lecturer,
    'GET',
    `/classes/${cls.id}/assignments`,
  );
  for (const w of plan.items.filter((a) => a.week <= 3)) {
    await call(lecturer, 'POST', `/assignments/${w.id}/publish`);
  }
  await call(lecturer, 'PUT', `/classes/${cls.id}/simulation`, {
    initialCapitalMinor: 1_000_000,
    adBudgetMinor: 150_000,
    weeks: 15,
    rounds: 5,
    markets: ['US', 'EU', 'JP', 'SG'],
    competitionLevel: 'MEDIUM',
    leaderboardVisible: true,
    publishedCriteria: ['revenue', 'marketing', 'serviceQuality', 'strategy'],
  });
  await call(lecturer, 'POST', `/classes/${cls.id}/scenarios`, {
    templateKey: 'LOGISTICS_COST_UP',
    title: { en: 'Freight costs increase', vi: 'Chi phí vận chuyển tăng' },
    description:
      'Hãng vận chuyển tăng cước 20% trong tuần này. Phí vận chuyển của các công ty trong lớp tự động tăng – hãy xem lại giá bán và điều kiện giao hàng.',
    effects: { logisticsCostPct: 20 },
  });
  const week1 = plan.items.find((a) => a.week === 1)!;
  const sub = await call<{ submission: { id: string } }>(
    mtfCeo,
    'POST',
    `/assignments/${week1.id}/my-submission/submit`,
    {
      text: 'Mekong Tropical Foods – hồ sơ công ty: tầm nhìn, sứ mệnh, sơ đồ tổ chức 5 chức danh (CEO, CMO, CSO, COO, CFO) và phân công nhiệm vụ.',
      links: ['https://example.com/mekong-tropical-foods/org-chart'],
    },
  );
  await call(lecturer, 'PUT', `/submissions/${sub.submission.id}/grade`, {
    scores: { strategy: 8.5, teamwork: 9 },
    feedback: 'Cơ cấu tổ chức rõ ràng. Cần bổ sung mục tiêu thị trường cụ thể cho từng chức danh.',
  });
  await call(lecturer, 'POST', `/assignments/${week1.id}/publish-grades`);

  // 14. phase 8: simulated AI buyers (offline provider unless Gemini is configured)
  const templates = await call<
    {
      key: string;
      name: string;
      company: string;
      country: string;
      style: string;
      difficulty: number;
      budgetPct: number;
      focus: { en: string };
      requirements: string;
      certifications: string[];
    }[]
  >(lecturer, 'GET', '/ai-buyer-templates');
  const aiBuyers: Record<string, string> = {};
  for (const tpl of templates) {
    const b = await call<{ id: string }>(lecturer, 'POST', `/classes/${cls.id}/ai-buyers`, {
      templateKey: tpl.key,
      name: tpl.name,
      company: tpl.company,
      country: tpl.country,
      style: tpl.style,
      difficulty: tpl.difficulty,
      budgetPct: tpl.budgetPct,
      focus: tpl.focus.en,
      requirements: tpl.requirements,
      certifications: [],
    });
    aiBuyers[tpl.key] = b.id;
  }
  await call(lecturer, 'POST', `/ai-buyers/${aiBuyers.US_DISTRIBUTOR}/rfqs`, {
    companyId: mtf,
    quantity: 3000,
  });

  // 15. phase 9: voucher, sponsored product, cost prices, a CRM lead and a purchase that came from the ad
  const now = Date.now();
  const period = {
    startsAt: new Date(now - 86_400_000).toISOString(),
    endsAt: new Date(now + 60 * 86_400_000).toISOString(),
  };
  await call(mtfCeo, 'POST', `/companies/${mtf}/vouchers`, {
    code: 'MANGO10',
    type: 'PERCENT',
    percent: 10,
    maxDiscountMinor: 2000,
    usageLimit: 100,
    perBuyerLimit: 3,
    ...period,
  });
  const mango = found.items[0]!.id;
  await call(mtfCeo, 'PUT', `/products/${mango}/cost`, { costPriceMinor: 260 });
  await call(mtfCeo, 'POST', `/companies/${mtf}/ad-campaigns`, {
    name: 'Soft dried mango – US & Singapore',
    productIds: [mango],
    keywords: ['dried mango', 'healthy snack'],
    markets: [],
    bidMinor: 45,
    budgetMinor: 60_000,
    ...period,
  });
  await call(mtfCeo, 'POST', `/companies/${mtf}/crm/leads`, {
    name: 'Trade fair contact – Singapore',
    organisation: 'Orchid Deli Pte (simulated)',
    type: 'RETAILER',
    country: 'SG',
    interest: 'Dried mango, 20 stores',
    valueUsdMinor: 350_000,
    nextFollowUpAt: new Date(now + 5 * 86_400_000).toISOString().slice(0, 10),
  });
  const shopper = await account('shopper@example.test', 'Demo Singapore Shopper', 'Buyer (B2C)');
  const ads = await call<{ items: { token: string; product: { id: string } }[] }>(
    shopper,
    'GET',
    '/public/sponsored?q=mango',
  );
  await call(shopper, 'POST', `/public/sponsored/${ads.items[0]!.token}/click`);
  await call(shopper, 'POST', '/cart/items', { productId: mango, quantity: 30 });
  const buy = await fetch(`${base}/checkout`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${shopper}`,
      'idempotency-key': 'seed-checkout-0002',
    },
    body: JSON.stringify({
      address: {
        fullName: 'Demo Shopper',
        line1: '10 Orchard Road',
        city: 'Singapore',
        postalCode: '238841',
        country: 'SG',
        phone: '+65 6555 0100',
        email: 'shopper@example.test',
      },
      paymentMethod: 'SIMULATED_CARD',
      paymentCurrency: 'USD',
      voucherCodes: ['MANGO10'],
    }),
  });
  if (!buy.ok) throw new Error(`seed checkout 2 failed: ${buy.status} ${await buy.text()}`);
  const bought = (await buy.json()) as { payment: { id: string } };
  await call(shopper, 'POST', `/payments/${bought.payment.id}/simulate`, { outcome: 'SUCCESS' });

  const file = resolve(process.cwd(), '../../demo-accounts.local.txt');
  writeFileSync(
    file,
    [
      `# VGTrade demo accounts – LOCAL EMULATOR ONLY (${new Date().toISOString()})`,
      `# Class ${code} (${cls.id}) – import: ${JSON.stringify(commit.summary)} – teams: ${formed.teamsCreated}`,
      '# Vietnam Global Coffee (student001–005) has submitted its plan and product VGC-DRIP-001 – sign in as the lecturer to approve both.',
      '# Education demo: 15-week plan (weeks 1–3 published), simulation config, an active freight scenario, Mekong Tropical Foods week 1 graded & published.',
      '# Growth demo: voucher MANGO10, a sponsored mango campaign with one sale, and a CRM lead at Mekong Tropical Foods.',
      '# AI demo: 4 simulated AI buyers in the class; the US distributor has sent an RFQ to Mekong Tropical Foods (quote it to see the AI negotiate).',
      '# B2B demo: buyer@example.test has an RFQ quoted by Mekong Tropical Foods (student006, CEO) with a pending counter-offer and a chat.',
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
