/**
 * Demo data for a hosted TRAINING environment (spec 60–61): 3 universities, 10 lecturers,
 * 10 classes, 300 students, 60 companies (20 of them the named sample companies), products,
 * orders, RFQs and quotations. Everything goes through the public API like a real user, so every
 * rule applies and every record is labelled simulated.
 *
 *   API_URL=…/api/v1 PROJECT=vgtrade WEB_API_KEY=… ACCESS_TOKEN=$(gcloud auth print-access-token) \
 *     node scripts/seed-demo.mjs
 *
 * Re-runnable: finished steps are remembered in .demo-seed-state.<project>.json. Passwords are
 * random and only written to demo-accounts.<project>.txt. Both files are git-ignored.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const {
  API_URL,
  PROJECT,
  WEB_API_KEY,
  ACCESS_TOKEN,
  AUTH_BASE = 'https://identitytoolkit.googleapis.com',
} = process.env;
if (!API_URL || !PROJECT || !WEB_API_KEY || !ACCESS_TOKEN) {
  console.error('API_URL, PROJECT, WEB_API_KEY and ACCESS_TOKEN are required');
  process.exit(1);
}
const health = await (await fetch(`${API_URL}/health`)).json();
if (health.mode !== 'TRAINING') {
  console.error('Refusing to seed: this API is not in TRAINING mode');
  process.exit(1);
}

// ------------------------------------------------------------------ resumable steps
const STATE = `.demo-seed-state.${PROJECT}.json`;
const state = existsSync(STATE)
  ? JSON.parse(readFileSync(STATE, 'utf8'))
  : { steps: {}, accounts: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state), { mode: 0o600 });
async function step(key, fn) {
  if (!(key in state.steps)) {
    state.steps[key] = (await fn()) ?? null;
    save();
  }
  return state.steps[key];
}

// ------------------------------------------------------------------ accounts
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function authCall(path, body, admin = true) {
  const url = admin
    ? `${AUTH_BASE}/v1/projects/${PROJECT}/accounts${path}`
    : `${AUTH_BASE}/v1/accounts${path}?key=${WEB_API_KEY}`;
  for (let i = 0; ; i++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(admin
          ? { authorization: `Bearer ${ACCESS_TOKEN}`, 'x-goog-user-project': PROJECT }
          : {}),
      },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (res.ok) return json;
    if ((res.status === 429 || res.status >= 500) && i < 6) {
      await sleep(1000 * 2 ** i);
      continue;
    }
    throw new Error(`auth ${path || 'create'} ${body.email ?? ''}: ${json.error?.message}`);
  }
}
// project password policy: at least one lower-case letter and one digit
const password = () => `Vg-${randomBytes(9).toString('base64url')}a${randomInt(10, 99)}`;

/** Create the account (or take over an imported one) with a known random password. */
async function prepare(email, fullName, role, claims) {
  if (state.accounts[email]) return state.accounts[email];
  const pwd = password();
  const found = (await authCall(':lookup', { email: [email] })).users?.[0];
  const localId =
    found?.localId ??
    (await authCall('', { email, password: pwd, displayName: fullName, emailVerified: true }))
      .localId;
  await authCall(':update', {
    localId,
    password: pwd,
    emailVerified: true,
    ...(claims ? { customAttributes: JSON.stringify(claims) } : {}),
  });
  state.accounts[email] = { email, pwd, role, fullName };
  save();
  return state.accounts[email];
}
const tokens = new Map();
async function login(email) {
  const cached = tokens.get(email);
  if (cached && Date.now() - cached.at < 45 * 60_000) return cached.token;
  const a = state.accounts[email];
  const signIn = () =>
    authCall(':signInWithPassword', { email, password: a.pwd, returnSecureToken: true }, false);
  let token = (await signIn()).idToken;
  if (!a.active) {
    await call(token, 'POST', '/me/activate');
    a.active = true;
    save();
    token = (await signIn()).idToken;
  }
  tokens.set(email, { token, at: Date.now() });
  return token;
}

// ------------------------------------------------------------------ API
async function call(token, method, path, body, headers = {}) {
  for (let i = 0; ; i++) {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json();
    const json = await res.json().catch(() => ({}));
    // reads and "too many requests" are safe to repeat; a failed write stops the run instead
    if ((res.status === 429 || (res.status >= 500 && method === 'GET')) && i < 7) {
      await sleep(2000 * (i + 1));
      continue;
    }
    const e = json.error ?? {};
    throw new Error(
      `${method} ${path} → ${res.status} ${e.message ?? ''} ${JSON.stringify(e.details ?? '')}`,
    );
  }
}
const as = async (email, method, path, body, headers) =>
  call(await login(email), method, path, body, headers);

// ------------------------------------------------------------------ data
const p = (sku, en, vi, categoryId, unit, usd, moq, weightGrams, costPct = 55) => ({
  sku,
  name: { en, vi },
  categoryId,
  unit,
  usd,
  moq,
  weightGrams,
  costPct,
});
/** Spec 60 – invented names for seed data, not statements about real businesses. */
const COMPANIES = [
  [
    'Vietnam Global Coffee',
    'agri-coffee-tea',
    'JP',
    [
      p(
        'VGC-DRIP',
        'Premium Drip Coffee (10 bags)',
        'Cà phê túi lọc cao cấp (10 gói)',
        'coffee',
        'box',
        890,
        100,
        150,
      ),
      p(
        'VGC-ROBUSTA',
        'Roasted Robusta Beans 500 g',
        'Cà phê Robusta rang hạt 500 g',
        'coffee',
        'bag',
        1150,
        50,
        520,
      ),
    ],
  ],
  [
    'Mekong Tropical Foods',
    'processed-food',
    'US',
    [
      p(
        'MTF-MANGO',
        'Soft Dried Mango 200 g',
        'Xoài sấy dẻo 200 g',
        'dried-fruit',
        'bag',
        450,
        200,
        210,
      ),
      p(
        'MTF-JACK',
        'Vacuum-fried Jackfruit 250 g',
        'Mít sấy giòn 250 g',
        'dried-fruit',
        'bag',
        380,
        200,
        260,
      ),
    ],
  ],
  [
    'Viet Bamboo Export',
    'handicrafts',
    'DE',
    [
      p(
        'VBE-TRAY',
        'Woven Bamboo Serving Tray',
        'Khay tre đan',
        'bamboo-rattan',
        'piece',
        1290,
        50,
        450,
      ),
      p(
        'VBE-BASKET',
        'Rattan Storage Basket',
        'Giỏ mây đựng đồ',
        'bamboo-rattan',
        'piece',
        1850,
        40,
        700,
      ),
    ],
  ],
  [
    'Lotus Natural Cosmetics',
    'cosmetics',
    'KR',
    [
      p(
        'LNC-SOAP',
        'Lotus Handmade Soap 100 g',
        'Xà phòng sen thủ công 100 g',
        'natural-cosmetics',
        'piece',
        520,
        100,
        110,
      ),
      p(
        'LNC-BALM',
        'Coconut Lip Balm',
        'Son dưỡng dầu dừa',
        'natural-cosmetics',
        'piece',
        390,
        200,
        25,
      ),
    ],
  ],
  [
    'Hanoi Ceramics Global',
    'ceramics',
    'JP',
    [
      p(
        'HCG-BOWL',
        'Hand-painted Bowl Set (4)',
        'Bộ 4 bát vẽ tay',
        'tableware',
        'set',
        3200,
        20,
        1600,
      ),
      p(
        'HCG-VASE',
        'Celadon Vase 30 cm',
        'Bình gốm men ngọc 30 cm',
        'decor-ceramics',
        'piece',
        4500,
        10,
        2100,
      ),
    ],
  ],
  [
    'Vietnam Organic Tea',
    'agri-coffee-tea',
    'GB',
    [
      p(
        'VOT-GREEN',
        'Highland Green Tea 100 g',
        'Trà xanh cao nguyên 100 g',
        'tea',
        'pack',
        680,
        100,
        120,
      ),
      p('VOT-LOTUS', 'Lotus-scented Tea 80 g', 'Trà ướp sen 80 g', 'tea', 'pack', 980, 60, 100),
    ],
  ],
  [
    'Green Vietnam Textile',
    'textiles-fashion',
    'AU',
    [
      p(
        'GVT-TOTE',
        'Organic Cotton Tote Bag',
        'Túi vải cotton hữu cơ',
        'bags-accessories',
        'piece',
        590,
        200,
        180,
      ),
      p('GVT-TOWEL', 'Bamboo Fibre Towel', 'Khăn sợi tre', 'apparel', 'piece', 720, 150, 220),
    ],
  ],
  [
    'Viet Cashew International',
    'agri-coffee-tea',
    'US',
    [
      p(
        'VCI-W320',
        'Roasted Cashew W320 500 g',
        'Hạt điều rang W320 500 g',
        'nuts-cashew',
        'bag',
        990,
        100,
        520,
      ),
      p(
        'VCI-SALT',
        'Sea-salt Cashew 250 g',
        'Hạt điều muối biển 250 g',
        'nuts-cashew',
        'bag',
        560,
        150,
        270,
      ),
    ],
  ],
  [
    'Mekong Coconut',
    'processed-food',
    'SG',
    [
      p(
        'MKC-OIL',
        'Virgin Coconut Oil 500 ml',
        'Dầu dừa nguyên chất 500 ml',
        'coconut-products',
        'bottle',
        890,
        80,
        720,
      ),
      p(
        'MKC-CHIP',
        'Toasted Coconut Chips 100 g',
        'Dừa sấy giòn 100 g',
        'coconut-products',
        'bag',
        310,
        200,
        115,
      ),
    ],
  ],
  [
    'Vietnam Wooden Living',
    'wood-furniture',
    'DE',
    [
      p('VWL-STOOL', 'Acacia Wood Stool', 'Ghế đẩu gỗ keo', 'furniture', 'piece', 4200, 20, 3800),
      p('VWL-BOARD', 'Acacia Cutting Board', 'Thớt gỗ keo', 'home-decor', 'piece', 1450, 50, 950),
    ],
  ],
  [
    'Golden Rice Vietnam',
    'agri-coffee-tea',
    'PH',
    [
      p(
        'GRV-ST25',
        'Fragrant Rice ST25 5 kg',
        'Gạo thơm ST25 5 kg',
        'rice',
        'bag',
        1350,
        100,
        5100,
      ),
      p('GRV-JASMINE', 'Jasmine Rice 5 kg', 'Gạo Jasmine 5 kg', 'rice', 'bag', 980, 200, 5100),
    ],
  ],
  [
    'Viet Spice Global',
    'agri-coffee-tea',
    'AE',
    [
      p('VSG-PEPPER', 'Black Pepper 500 g', 'Tiêu đen 500 g', 'spices', 'bag', 760, 100, 520),
      p('VSG-CINN', 'Cinnamon Sticks 250 g', 'Quế thanh 250 g', 'spices', 'bag', 540, 100, 270),
    ],
  ],
  [
    'Vietnam Silk Heritage',
    'textiles-fashion',
    'FR',
    [
      p('VSH-SCARF', 'Hand-woven Silk Scarf', 'Khăn lụa dệt tay', 'silk', 'piece', 2900, 30, 90),
      p('VSH-TIE', 'Silk Tie', 'Cà vạt lụa', 'silk', 'piece', 2100, 40, 70),
    ],
  ],
  [
    'Viet Eco Packaging',
    'green-products',
    'DE',
    [
      p(
        'VEP-BOX',
        'Bagasse Food Box (50)',
        'Hộp bã mía (50 cái)',
        'eco-packaging',
        'pack',
        850,
        200,
        900,
      ),
      p(
        'VEP-STRAW',
        'Reusable Bamboo Straws (100)',
        'Ống hút tre (100 cái)',
        'reusable-products',
        'pack',
        780,
        100,
        400,
      ),
    ],
  ],
  [
    'Saigon Fashion Export',
    'textiles-fashion',
    'CA',
    [
      p('SFE-LINEN', 'Linen Shirt', 'Áo sơ mi vải lanh', 'apparel', 'piece', 1900, 50, 260),
      p('SFE-DRESS', 'Cotton Summer Dress', 'Váy cotton mùa hè', 'apparel', 'piece', 2400, 40, 300),
    ],
  ],
  [
    'Vietnam Honey Global',
    'processed-food',
    'KR',
    [
      p(
        'VHG-COFFEE',
        'Coffee Blossom Honey 500 g',
        'Mật ong hoa cà phê 500 g',
        'honey',
        'bottle',
        1190,
        60,
        750,
      ),
      p(
        'VHG-GIFT',
        'Honey Gift Box (3 jars)',
        'Hộp quà mật ong (3 hũ)',
        'honey',
        'box',
        2600,
        30,
        1200,
      ),
    ],
  ],
  [
    'Viet Chocolate House',
    'processed-food',
    'JP',
    [
      p(
        'VCH-70',
        'Single-origin Chocolate 70 % 80 g',
        'Sô-cô-la nguyên bản 70% 80 g',
        'chocolate-confectionery',
        'piece',
        480,
        150,
        90,
      ),
      p(
        'VCH-NIBS',
        'Cacao Nibs 200 g',
        'Hạt ca cao vụn 200 g',
        'chocolate-confectionery',
        'bag',
        760,
        80,
        215,
      ),
    ],
  ],
  [
    'Mekong Food Solutions',
    'processed-food',
    'SG',
    [
      p(
        'MFS-SAUCE',
        'Premium Fish Sauce 500 ml',
        'Nước mắm cao cấp 500 ml',
        'sauces-condiments',
        'bottle',
        620,
        100,
        900,
      ),
      p(
        'MFS-NOODLE',
        'Rice Noodles 400 g',
        'Bún khô 400 g',
        'processed-food',
        'pack',
        290,
        300,
        420,
      ),
    ],
  ],
  [
    'Vietnam Leather Goods',
    'textiles-fashion',
    'IT',
    [
      p(
        'VLG-WALLET',
        'Leather Card Wallet',
        'Ví da đựng thẻ',
        'leather-goods',
        'piece',
        1800,
        50,
        80,
      ),
      p(
        'VLG-BELT',
        'Full-grain Leather Belt',
        'Thắt lưng da nguyên tấm',
        'leather-goods',
        'piece',
        2600,
        40,
        220,
      ),
    ],
  ],
  [
    'Viet Smart Electronics',
    'industrial-electronics',
    'AU',
    [
      p(
        'VSE-LED',
        'USB-C LED Desk Lamp',
        'Đèn bàn LED USB-C',
        'electronics',
        'piece',
        2300,
        50,
        600,
      ),
      p('VSE-CABLE', 'USB-C Cable 2 m', 'Cáp USB-C 2 m', 'components', 'piece', 490, 200, 60),
    ],
  ],
];
const UNIVERSITIES = [
  ['demo-university', 'Trường Đại học Demo A', 'UNI-A', 4],
  ['demo-university-b', 'Trường Đại học Demo B', 'UNI-B', 3],
  ['demo-university-c', 'Trường Đại học Demo C', 'UNI-C', 3],
];
const BUYERS = [
  ['buyer1@example.test', 'Demo Buyer – San Francisco', 'US', 'San Francisco', '94105'],
  ['buyer2@example.test', 'Demo Buyer – Tokyo', 'JP', 'Tokyo', '100-0001'],
  ['buyer3@example.test', 'Demo Buyer – Berlin', 'DE', 'Berlin', '10115'],
  ['buyer4@example.test', 'Demo Buyer – Singapore', 'SG', 'Singapore', '238841'],
  ['buyer5@example.test', 'Demo Buyer – Sydney', 'AU', 'Sydney', '2000'],
];
const MARKETS = ['US', 'JP', 'DE', 'SG', 'AU', 'EU', 'GB', 'KR', 'CA', 'FR', 'IT', 'AE', 'PH'];
const PLAN_FIELDS = [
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
];
const ROLES = ['CEO', 'CMO', 'CFO', 'COO', 'CSO'];
const pad = (n, w = 3) => String(n).padStart(w, '0');
const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString();

// ------------------------------------------------------------------ 1. platform and universities
const ADMIN = 'admin@example.test';
await prepare(ADMIN, 'Demo Super Admin', 'Super Admin', { platformRoles: ['SUPER_ADMIN'] });
await step('catalog', () => as(ADMIN, 'POST', '/admin/catalog/bootstrap'));
const classes = [];
for (const [u, [slug, name, shortName, count]] of UNIVERSITIES.entries()) {
  await step(`uni:${slug}`, () =>
    as(ADMIN, 'POST', '/universities', { name, shortName, slug, country: 'VN' }),
  );
  const ua = u === 0 ? 'university@example.test' : `university${u + 1}@example.test`;
  await step(`uni-admin:${slug}`, () =>
    as(ADMIN, 'POST', '/memberships', {
      email: ua,
      fullName: `Quản trị ${shortName}`,
      scopeType: 'UNIVERSITY',
      scopeId: slug,
      roles: ['UNIVERSITY_ADMIN'],
    }),
  );
  await prepare(ua, `Quản trị ${shortName}`, `University Admin ${shortName}`);
  const fac = await step(`fac:${slug}`, () =>
    as(ua, 'POST', `/universities/${slug}/faculties`, {
      name: 'Kinh tế và Kinh doanh quốc tế',
      code: 'KTKDQT',
    }),
  );
  const sem = await step(`sem:${slug}`, () =>
    as(ua, 'POST', `/universities/${slug}/semesters`, {
      code: '2026-HK2',
      name: 'Học kỳ 2, 2026–2027',
      startDate: '2027-01-04',
      endDate: '2027-05-29',
    }),
  );
  const course = await step(`course:${slug}`, () =>
    as(ua, 'POST', `/universities/${slug}/courses`, {
      code: 'ECOM301',
      name: 'Cross-border E-commerce',
      facultyId: fac.id,
    }),
  );
  for (let c = 1; c <= count; c++) {
    const no = classes.length + 1;
    const code = `ECOM-${shortName}-${pad(c, 2)}`;
    const cls = await step(`class:${code}`, () =>
      as(ua, 'POST', `/universities/${slug}/classes`, {
        code,
        name: `Thương mại điện tử xuyên biên giới – lớp ${c}`,
        semesterId: sem.id,
        courseId: course.id,
      }),
    );
    const lecturer = no === 1 ? 'lecturer@example.test' : `lecturer${pad(no, 2)}@example.test`;
    await step(`lecturer:${code}`, () =>
      as(ua, 'POST', '/memberships', {
        email: lecturer,
        fullName: `Giảng viên Demo ${pad(no, 2)}`,
        scopeType: 'CLASS',
        scopeId: cls.id,
        roles: ['LECTURER'],
      }),
    );
    await prepare(lecturer, `Giảng viên Demo ${pad(no, 2)}`, `Lecturer ${code}`);
    classes.push({ no, code, id: cls.id, lecturer });
  }
}
console.warn(`structure ready: ${classes.length} classes`);

// ------------------------------------------------------------------ 2. classes in parallel
const shop = [];
async function setupClass({ no, code, id, lecturer }) {
  const first = (no - 1) * 30 + 1;
  const company = (g) =>
    g <= 2 ? COMPANIES[(no - 1) * 2 + g - 1][0] : `Demo Trading ${code.slice(5)} ${g}`;
  await step(`import:${code}`, async () => {
    const rows = ['Student ID,Full name,Email,Class ID,Group,Company,Role'];
    for (let i = 0; i < 30; i++) {
      const s = pad(first + i);
      const g = Math.floor(i / 5) + 1;
      rows.push(
        `SV${s},Sinh viên ${s},student${s}@example.test,${code},Group ${pad(g, 2)},${company(g)},${ROLES[i % 5]}`,
      );
    }
    const preview = await as(lecturer, 'POST', `/classes/${id}/students/import/preview`, {
      fileName: 'demo.csv',
      contentBase64: Buffer.from(rows.join('\n')).toString('base64'),
    });
    const done = await as(
      lecturer,
      'POST',
      `/classes/${id}/students/import/${preview.jobId}/commit`,
    );
    return done.summary;
  });
  await step(`teams:${code}`, () => as(lecturer, 'POST', `/classes/${id}/teams/from-import`));
  for (let i = 0; i < 30; i++) {
    const s = pad(first + i);
    await prepare(
      `student${s}@example.test`,
      `Sinh viên ${s}`,
      `${ROLES[i % 5]} – ${company(Math.floor(i / 5) + 1)}`,
    );
  }
  await step(`simulation:${code}`, () =>
    as(lecturer, 'PUT', `/classes/${id}/simulation`, {
      initialCapitalMinor: 1_000_000,
      adBudgetMinor: 150_000,
      markets: ['US', 'JP', 'DE', 'SG'],
      leaderboardVisible: true,
    }),
  );
  await step(`plan15:${code}`, async () => {
    const monday = new Date();
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    await as(lecturer, 'POST', `/classes/${id}/assignments/apply-plan`, {
      startDate: monday.toISOString().slice(0, 10),
    });
    const list = await as(lecturer, 'GET', `/classes/${id}/assignments`);
    for (const a of list.items.filter((x) => x.week <= 3))
      await as(lecturer, 'POST', `/assignments/${a.id}/publish`);
  });
  const teams = await as(lecturer, 'GET', `/classes/${id}/teams`);
  for (const g of [1, 2]) {
    const [name, industry, market, products] = COMPANIES[(no - 1) * 2 + g - 1];
    const ceo = `student${pad(first + (g - 1) * 5)}@example.test`;
    const co = teams.find((t) => t.name === `Group ${pad(g, 2)}`).companyId;
    await step(`company:${name}`, async () => {
      await as(ceo, 'PATCH', `/companies/${co}`, {
        industry,
        mainProducts: products.map((x) => x.name.en).join(', '),
        targetMarkets: [market],
        introduction: `${name} is a simulated student company exporting Vietnamese products.`,
      });
      await as(
        ceo,
        'PUT',
        `/companies/${co}/plan`,
        Object.fromEntries(
          PLAN_FIELDS.map((k) => [k, `${name}: ${k} for the export plan (simulated demo text).`]),
        ),
      );
      await as(ceo, 'POST', `/companies/${co}/plan/submit`);
    });
    await step(`approve:${name}`, () =>
      as(lecturer, 'POST', `/companies/${co}/plan/approve`, { comment: 'Approved (demo).' }),
    );
    await step(`store:${name}`, () => as(ceo, 'POST', `/companies/${co}/store/publish`));
    for (const x of products) {
      const prod = await step(`product:${x.sku}`, () =>
        as(ceo, 'POST', `/companies/${co}/products`, {
          sku: x.sku,
          name: x.name,
          description: {
            en: `${x.name.en} made in Vietnam by ${name}, a student training company (simulated).`,
            vi: `${x.name.vi} sản xuất tại Việt Nam, sản phẩm thực hành của ${name} (mô phỏng).`,
          },
          categoryId: x.categoryId,
          unit: x.unit,
          currency: 'USD',
          retailPriceMinor: x.usd,
          wholesaleTiers: [
            { minQty: x.moq, unitPriceMinor: Math.round(x.usd * 0.8) },
            { minQty: x.moq * 5, unitPriceMinor: Math.round(x.usd * 0.7) },
          ],
          moq: x.moq,
          weightGrams: x.weightGrams,
          allowedMarkets: MARKETS,
        }),
      );
      await step(`cost:${x.sku}`, () =>
        as(ceo, 'PUT', `/products/${prod.id}/cost`, {
          costPriceMinor: Math.round((x.usd * x.costPct) / 100),
        }),
      );
      await step(`stock:${x.sku}`, () =>
        as(
          ceo,
          'POST',
          `/companies/${co}/inventory/transactions`,
          {
            type: 'RECEIPT',
            warehouseId: `${co}-main`,
            sku: x.sku,
            quantity: 2000,
            lotNumber: `LOT-${x.sku}`,
            expiryDate: '2028-06-30',
          },
          { 'Idempotency-Key': `seed-stock-${x.sku}` },
        ),
      );
      await step(`submit:${x.sku}`, () => as(ceo, 'POST', `/products/${prod.id}/submit`));
      await step(`review:${x.sku}`, () => as(lecturer, 'POST', `/products/${prod.id}/approve`, {}));
      await step(`publish:${x.sku}`, () => as(ceo, 'POST', `/products/${prod.id}/publish`));
      shop.push({ ...x, id: prod.id, co, ceo, company: name });
    }
  }
  console.warn(`class ${code} ready`);
}
for (let i = 0; i < classes.length; i += 5)
  await Promise.all(classes.slice(i, i + 5).map(setupClass));
shop.sort((a, b) => a.sku.localeCompare(b.sku));

// ------------------------------------------------------------------ 3. buyers, orders, RFQs
for (const [b, [email, name, country, city, postalCode]] of BUYERS.entries()) {
  await prepare(email, name, `Buyer ${country}`);
  for (let o = 0; o < 5; o++) {
    const x = shop[(b * 7 + o * 9) % shop.length];
    const key = `order-${b}-${o}`;
    const placed = await step(key, async () => {
      await as(email, 'POST', '/cart/items', { productId: x.id, quantity: 5 + o * 10 });
      return as(
        email,
        'POST',
        '/checkout',
        {
          address: {
            fullName: name,
            line1: '1 Demo Street',
            city,
            postalCode,
            country,
            phone: '+1 415 555 0100',
            email,
          },
          paymentMethod: 'SIMULATED_CARD',
          paymentCurrency: 'USD',
        },
        { 'Idempotency-Key': `seed-${key}-checkout` },
      ).then((r) => ({ payment: r.payment.id, order: r.orders[0].id }));
    });
    await step(`${key}-paid`, () =>
      as(email, 'POST', `/payments/${placed.payment}/simulate`, { outcome: 'SUCCESS' }).then(
        () => 1,
      ),
    );
    if (o < 2)
      await step(`${key}-shipped`, async () => {
        await as(x.ceo, 'POST', `/orders/${placed.order}/process`);
        await as(x.ceo, 'POST', `/orders/${placed.order}/ship`, { carrier: 'DHL' });
        for (let k = 0; k < 2; k++)
          await as(x.ceo, 'POST', `/orders/${placed.order}/shipment/advance`);
        await as(email, 'POST', `/orders/${placed.order}/reviews`, {
          productId: x.id,
          rating: 5 - (b % 2),
          comment: 'Good quality and careful packaging (simulated review).',
        });
      });
  }
  for (let r = 0; r < 3; r++) {
    const x = shop[(b * 5 + r * 11 + 3) % shop.length];
    const rfq = await step(`rfq-${b}-${r}`, () =>
      as(email, 'POST', '/rfqs', {
        productName: x.name.en,
        categoryId: x.categoryId,
        quantity: x.moq * 10,
        unit: x.unit,
        specifications: `Export packaging, English label, documents for ${country}. Demo request.`,
        targetPrice: { amountMinor: Math.round(x.usd * 0.6), currency: 'USD' },
        destinationCountry: country,
        destinationPort: city,
        preferredIncoterm: 'FOB',
        validDays: 60,
        ...(r === 2 ? { invitedCompanyId: x.co, productId: x.id } : {}),
      }).then((v) => ({ id: v.rfq.id })),
    );
    if (r === 0) continue; // left open for students to answer
    const q = `${rfq.id}-${x.co}`;
    await step(`quote-${b}-${r}`, async () => {
      await as(x.ceo, 'PUT', `/rfqs/${rfq.id}/quotations/${x.co}`, {
        currency: 'USD',
        items: [
          {
            productId: x.id,
            description: x.name.en,
            quantity: x.moq * 10,
            unit: x.unit,
            unitPriceMinor: Math.round(x.usd * 0.66),
          },
        ],
        incoterm: 'FOB',
        namedPlace: 'Ho Chi Minh City',
        validUntil: iso(40).slice(0, 10),
        paymentTerms: 'TT_30_70',
        leadTimeDays: 30,
        sample: { available: true, priceMinor: x.usd, quantity: 2 },
      });
      await as(x.ceo, 'POST', `/quotations/${q}/send`);
    });
    if (r === 1)
      await step(`counter-${b}`, () =>
        as(email, 'POST', `/quotations/${q}/counter`, {
          message: 'Could you improve the price for a first order?',
          targetUnitPriceMinor: Math.round(x.usd * 0.62),
        }).then(() => 1),
      );
    else
      await step(`accept-${b}`, async () => {
        const a = await as(email, 'POST', `/quotations/${q}/accept`, { version: 1 });
        await as(email, 'POST', `/payments/${a.payment.id}/simulate`, { outcome: 'SUCCESS' });
      });
  }
}
await step('ai-buyers', async () => {
  const [c] = classes;
  for (const t of await as(c.lecturer, 'GET', '/ai-buyer-templates'))
    await as(c.lecturer, 'POST', `/classes/${c.id}/ai-buyers`, {
      templateKey: t.key,
      name: t.name,
      company: t.company,
      country: t.country,
      style: t.style,
      difficulty: t.difficulty,
      budgetPct: t.budgetPct,
      focus: t.focus.en,
      requirements: t.requirements,
      certifications: [],
    });
});

const file = `demo-accounts.${PROJECT}.txt`;
writeFileSync(
  file,
  [
    `# VGTrade demo accounts – ${API_URL} – training data only. Keep this file private.`,
    ...Object.values(state.accounts).map(
      (a) => `${a.role.padEnd(44)} ${a.email.padEnd(32)} ${a.pwd}`,
    ),
    '',
  ].join('\n'),
  { mode: 0o600 },
);
console.warn(`Demo data complete. ${Object.keys(state.accounts).length} accounts → ${file}`);
