/**
 * T24 load test: many signed-in people browsing at the same time, each with a pause between pages.
 *   API_URL=…/api/v1 WEB_API_KEY=… ACCOUNTS=.demo-seed-state.vgtrade.json USERS=500 SECONDS=180 \
 *     node scripts/load-test.mjs
 * Targets of spec 56: 95 % of reads within 500 ms, of searches within 1 s; fewer than 1 % failures.
 */
import { readFileSync } from 'node:fs';

const {
  API_URL,
  WEB_API_KEY,
  ACCOUNTS,
  USERS = '500',
  SECONDS = '180',
  RAMP = '60',
  LIMIT_MS = '500',
  SEARCH_LIMIT_MS = '1000',
} = process.env;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const accounts = Object.values(JSON.parse(readFileSync(ACCOUNTS, 'utf8')).accounts).filter((a) =>
  /^(student|buyer|lecturer)/.test(a.email),
);

async function signIn(a) {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${WEB_API_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: a.email, password: a.pwd, returnSecureToken: true }),
    },
  );
  const json = await res.json();
  if (!res.ok) throw new Error(`${a.email}: ${json.error?.message}`);
  return json.idToken;
}

const results = new Map();
async function get(token, name, path, method = 'GET') {
  const t0 = performance.now();
  let status = 0;
  let body;
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
    });
    status = res.status;
    body = await res.json().catch(() => null);
  } catch {
    // network error counts as status 0
  }
  const r = results.get(name) ?? { ms: [], bad: {} };
  r.ms.push(performance.now() - t0);
  if (status < 200 || status >= 300) r.bad[status] = (r.bad[status] ?? 0) + 1;
  results.set(name, r);
  return body;
}

const people = [];
for (let i = 0; i < accounts.length; i += 10)
  people.push(
    ...(await Promise.all(
      accounts.slice(i, i + 10).map(async (a) => {
        let token = await signIn(a);
        await fetch(`${API_URL}/me/activate`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}` },
        });
        token = await signIn(a);
        const me = await (
          await fetch(`${API_URL}/me/memberships`, {
            headers: { authorization: `Bearer ${token}` },
          })
        ).json();
        const m = me.memberships ?? [];
        return {
          token,
          company: m.find((x) => x.scopeType === 'COMPANY')?.companyId,
          cls: m.find((x) => x.scopeType === 'CLASS')?.classId,
        };
      }),
    )),
  );
console.warn(`${people.length} accounts signed in`);
results.clear();

const WORDS = ['coffee', 'mango', 'bamboo', 'tea', 'silk', 'rice', 'honey', 'cashew', 'ceramic'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const end = Date.now() + Number(SECONDS) * 1000;
async function visitor(n) {
  const u = people[n % people.length];
  await sleep(Math.random() * Number(RAMP) * 1000); // people do not all arrive in the same second
  while (Date.now() < end) {
    await get(u.token, 'home', '/public/home?currency=USD');
    await sleep(3000 + Math.random() * 5000);
    const found = await get(u.token, 'search', `/public/products?q=${pick(WORDS)}&currency=USD`);
    await sleep(3000 + Math.random() * 5000);
    const item = found?.items?.length ? pick(found.items) : null;
    if (item) await get(u.token, 'product', `/public/products/${item.id}`);
    await sleep(3000 + Math.random() * 5000);
    await get(u.token, 'notifications', '/me/notifications');
    if (u.company) await get(u.token, 'dashboard', `/companies/${u.company}/dashboard`);
    if (u.cls) await get(u.token, 'assignments', `/classes/${u.cls}/assignments`);
    await sleep(3000 + Math.random() * 5000);
  }
}
const started = Date.now();
await Promise.all(Array.from({ length: Number(USERS) }, (_, n) => visitor(n)));

const q = (ms, f) => Math.round(ms[Math.min(ms.length - 1, Math.floor(ms.length * f))]);
const row = (name, ms, bad) => {
  ms.sort((a, b) => a - b);
  console.warn(
    `${name.padEnd(14)} n=${String(ms.length).padStart(6)}  p50=${q(ms, 0.5)}  p95=${q(ms, 0.95)}  p99=${q(ms, 0.99)} ms  failed=${JSON.stringify(bad)}`,
  );
};
const all = [];
const bad = {};
for (const [name, r] of results) {
  row(name, r.ms, r.bad);
  all.push(...r.ms);
  for (const [k, v] of Object.entries(r.bad)) bad[k] = (bad[k] ?? 0) + v;
}
row('TOTAL', all, bad);
const failed = Object.values(bad).reduce((s, v) => s + v, 0);
const rate = (failed / all.length) * 100;
const reads = [...results].filter(([n]) => n !== 'search').flatMap(([, r]) => r.ms);
reads.sort((a, b) => a - b);
const readP95 = q(reads, 0.95);
const searchP95 = q(results.get('search').ms, 0.95);
const pass = rate < 1 && readP95 <= Number(LIMIT_MS) && searchP95 <= Number(SEARCH_LIMIT_MS);
console.warn(
  `${USERS} users, ${Math.round(all.length / ((Date.now() - started) / 1000))} requests/s, ${rate.toFixed(2)} % failed, p95 reads ${readP95} ms, p95 search ${searchP95} ms → ${pass ? 'PASS' : 'FAIL'}`,
);
process.exit(pass ? 0 : 1);
