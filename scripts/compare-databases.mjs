/**
 * T20 restore drill: compares every document of a restored Firestore database with the source as
 * it was at the snapshot time (names and contents, sub-collections included). Read only.
 *   PROJECT=vgtrade SNAPSHOT=2026-01-01T00:00:00Z RESTORED=restore-drill \
 *     ACCESS_TOKEN=$(gcloud auth print-access-token) node scripts/compare-databases.mjs
 */
import { createHash } from 'node:crypto';

const { PROJECT, SNAPSHOT, RESTORED, SOURCE = '(default)', ACCESS_TOKEN } = process.env;
if (!PROJECT || !SNAPSHOT || !RESTORED || !ACCESS_TOKEN) {
  console.error('PROJECT, SNAPSHOT, RESTORED and ACCESS_TOKEN are required');
  process.exit(1);
}
const PAGE = 1000;
/** Object keys have no fixed order, so sort them before hashing. */
const stable = (v) =>
  Array.isArray(v)
    ? v.map(stable)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, stable(v[k])]),
        )
      : v;

async function load(database, readTime) {
  const root = `projects/${PROJECT}/databases/${database}/documents`;
  const docs = new Map();
  let last;
  for (;;) {
    const res = await fetch(`https://firestore.googleapis.com/v1/${root}:runQuery`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${ACCESS_TOKEN}`,
        'content-type': 'application/json',
        'x-goog-user-project': PROJECT,
      },
      body: JSON.stringify({
        ...(readTime ? { readTime } : {}),
        structuredQuery: {
          from: [{ allDescendants: true }],
          orderBy: [{ field: { fieldPath: '__name__' } }],
          limit: PAGE,
          ...(last ? { startAt: { before: false, values: [{ referenceValue: last }] } } : {}),
        },
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`${database}: ${JSON.stringify(json).slice(0, 400)}`);
    const page = json.filter((r) => r.document).map((r) => r.document);
    for (const d of page) {
      const path = d.name.slice(root.length + 1);
      const text = JSON.stringify(stable(d.fields ?? {}));
      docs.set(path, createHash('sha256').update(text).digest('hex'));
    }
    if (page.length < PAGE) return docs;
    last = page.at(-1).name;
  }
}

const [source, restored] = await Promise.all([load(SOURCE, SNAPSHOT), load(RESTORED)]);
const missing = [...source.keys()].filter((k) => !restored.has(k));
const extra = [...restored.keys()].filter((k) => !source.has(k));
const different = [...source].filter(([k, h]) => restored.has(k) && restored.get(k) !== h);
const perCollection = {};
for (const k of restored.keys()) {
  const name = k.split('/').at(-2);
  perCollection[name] = (perCollection[name] ?? 0) + 1;
}
console.warn(perCollection);
console.warn(
  `source ${source.size}, restored ${restored.size}, missing ${missing.length}, extra ${extra.length}, different ${different.length}`,
);
const ok = source.size > 0 && !missing.length && !extra.length && !different.length;
console.warn(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
