import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { getBytes, ref, uploadString } from 'firebase/storage';
import { afterAll, beforeAll, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-vgtrade',
    storage: { rules: readFileSync(resolve(__dirname, '../../firebase/storage.rules'), 'utf8') },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    await uploadString(ref(ctx.storage(), 'public/products/p1.txt'), 'img');
    await uploadString(ref(ctx.storage(), 'companies/co_a/kyb/license.txt'), 'secret');
  });
});

afterAll(async () => {
  await env?.cleanup();
});

describe('storage rules', () => {
  it('public assets are readable by anyone', async () => {
    await assertSucceeds(
      getBytes(ref(env.unauthenticatedContext().storage(), 'public/products/p1.txt')),
    );
  });

  it('private files are not readable, even when signed in', async () => {
    await assertFails(
      getBytes(ref(env.authenticatedContext('alice').storage(), 'companies/co_a/kyb/license.txt')),
    );
  });

  it('clients cannot upload anywhere (uploads go through the API)', async () => {
    const s = env.authenticatedContext('alice').storage();
    await assertFails(uploadString(ref(s, 'public/products/evil.txt'), 'x'));
    await assertFails(uploadString(ref(s, 'companies/co_b/doc.txt'), 'x'));
  });
});
