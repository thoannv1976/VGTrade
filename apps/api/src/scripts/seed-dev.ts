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
  for (const [n, r] of [
    ['001', 'CEO'],
    ['002', 'CMO'],
    ['003', 'CFO'],
  ] as const) {
    await account(`student${n}@example.test`, `Sinh viên ${n}`, `Student – ${r}`);
  }

  const file = resolve(process.cwd(), '../../demo-accounts.local.txt');
  writeFileSync(
    file,
    [
      `# VGTrade demo accounts – LOCAL EMULATOR ONLY (${new Date().toISOString()})`,
      `# Class ${code} (${cls.id}) – import: ${JSON.stringify(commit.summary)}`,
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
