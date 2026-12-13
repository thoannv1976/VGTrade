/**
 * The Firestore emulator runs queries without composite indexes; the real database refuses them.
 * This setup file records every query the tests execute and fails the file when
 * firebase/firestore.indexes.json has no index for it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Query } from 'firebase-admin/firestore';
import { afterAll, expect } from 'vitest';

interface IndexField {
  fieldPath: string;
  order?: 'ASCENDING' | 'DESCENDING';
  arrayConfig?: string;
}
const indexes = (
  JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, '../../../../firebase/firestore.indexes.json'),
      'utf8',
    ),
  ) as { indexes: { collectionGroup: string; fields: IndexField[] }[] }
).indexes;

type Dir = 'ASCENDING' | 'DESCENDING';
interface Shape {
  collection: string;
  equal: string[];
  array: string[];
  /** Range / order fields in index order. */
  sorted: { field: string; dir: Dir | null }[];
}

// Query internals: the only place that knows filters and orders after a query is built.
interface Options {
  collectionId: string;
  filters: { field?: { formattedName: string }; op?: string; filters?: Options['filters'] }[];
  fieldOrders: { field: { formattedName: string }; direction: Dir }[];
}

export function shapeOf(o: Options, summed: string[] = []): Shape {
  const s: Shape = { collection: o.collectionId, equal: [], array: [], sorted: [] };
  const walk = (filters: Options['filters']) => {
    for (const f of filters) {
      if (f.filters) walk(f.filters);
      else if (f.op === 'EQUAL' || f.op === 'IN') s.equal.push(f.field!.formattedName);
      else if (f.op?.startsWith('ARRAY_CONTAINS')) s.array.push(f.field!.formattedName);
      else if (!s.sorted.some((x) => x.field === f.field!.formattedName))
        s.sorted.push({ field: f.field!.formattedName, dir: null });
    }
  };
  walk(o.filters);
  for (const order of o.fieldOrders) {
    const field = order.field.formattedName;
    if (field === '__name__') continue;
    const known = s.sorted.find((x) => x.field === field);
    if (known) known.dir = order.direction;
    else s.sorted.push({ field, dir: order.direction });
  }
  for (const field of summed)
    if (!s.sorted.some((x) => x.field === field)) s.sorted.push({ field, dir: null });
  return s;
}

/** Equality filters alone, or one sorted field alone, use the automatic single-field indexes. */
export function needsComposite(s: Shape): boolean {
  if (s.array.length) return s.equal.length + s.sorted.length > 0;
  return s.sorted.length > 1 || (s.sorted.length === 1 && s.equal.length > 0);
}

export function hasIndex(s: Shape): boolean {
  return indexes.some((i) => {
    if (i.collectionGroup !== s.collection) return false;
    const eq = s.equal.length + s.array.length;
    if (i.fields.length !== eq + s.sorted.length) return false;
    const head = i.fields.slice(0, eq);
    if (!s.equal.every((f) => head.some((x) => x.fieldPath === f && x.order))) return false;
    if (!s.array.every((f) => head.some((x) => x.fieldPath === f && x.arrayConfig))) return false;
    const tail = i.fields.slice(eq);
    const fits = (flip: boolean) =>
      s.sorted.every(
        (x, k) =>
          tail[k]!.fieldPath === x.field && (x.dir === null || (tail[k]!.order === x.dir) !== flip),
      );
    return fits(false) || fits(true);
  });
}

const missing = new Set<string>();
function record(query: unknown, summed: string[] = []) {
  const o = (query as { _queryOptions?: Options })._queryOptions;
  if (!o) throw new Error('index guard: the Firestore SDK changed its query internals');
  const s = shapeOf(o, summed);
  if (needsComposite(s) && !hasIndex(s)) missing.add(JSON.stringify(s));
}

// transactions and plain reads both end in _getResponse
const proto = Query.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
const response = proto._getResponse;
if (!response) throw new Error('index guard: Query._getResponse not found');
proto._getResponse = function (this: unknown, ...args: unknown[]) {
  record(this);
  return response.apply(this, args);
};
const aggregate = proto.aggregate!; // count() goes through aggregate()
proto.aggregate = function (this: unknown, ...args: unknown[]) {
  const q = aggregate.apply(this, args) as { get: () => unknown };
  const summed = Object.values(args[0] as Record<string, { _field?: unknown }>)
    .map((x) => x._field)
    .filter(Boolean)
    .map(String);
  const get = q.get.bind(q);
  q.get = () => {
    record(this, summed);
    return get();
  };
  return q;
};

afterAll(() => {
  expect([...missing].sort(), 'queries without an index in firestore.indexes.json').toEqual([]);
});
