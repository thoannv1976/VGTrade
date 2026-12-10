import type { Firestore } from 'firebase-admin/firestore';

/** Sequential, human-readable document numbers (e.g. RFQ-2026-000042). */
export async function nextNumber(db: Firestore, counter: string, prefix: string): Promise<string> {
  const ref = db.collection('counters').doc(counter);
  const n = await db.runTransaction(async (tx) => {
    const cur = ((await tx.get(ref)).get('value') as number | undefined) ?? 0;
    tx.set(ref, { value: cur + 1 });
    return cur + 1;
  });
  return `${prefix}-${new Date().getFullYear()}-${String(n).padStart(6, '0')}`;
}
