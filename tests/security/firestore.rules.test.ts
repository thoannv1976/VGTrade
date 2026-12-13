import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-vgtrade',
    firestore: {
      rules: readFileSync(resolve(__dirname, '../../firebase/firestore.rules'), 'utf8'),
    },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/alice'), { email: 'alice@example.test', status: 'ACTIVE' });
    await setDoc(doc(db, 'users/bob'), { email: 'bob@example.test', status: 'ACTIVE' });
    await setDoc(doc(db, 'memberships/m1'), {
      userId: 'alice',
      companyId: 'co_a',
      roles: ['COMPANY_CEO'],
    });
    await setDoc(doc(db, 'companies/co_a'), { name: 'Vietnam Global Coffee', tenantId: 'uni_a' });
    await setDoc(doc(db, 'productCosts/p1'), { costMinor: 300, companyId: 'co_a' });
    await setDoc(doc(db, 'categories/coffee'), { name: { en: 'Coffee & Tea' } });
    await setDoc(doc(db, 'products/p_pub'), { status: 'PUBLISHED', companyId: 'co_a' });
    await setDoc(doc(db, 'products/p_draft'), { status: 'DRAFT', companyId: 'co_a' });
  });
});

const alice = () => env.authenticatedContext('alice').firestore();
const anon = () => env.unauthenticatedContext().firestore();

describe('users', () => {
  it('a user reads only their own profile', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'users/alice')));
    await assertFails(getDoc(doc(alice(), 'users/bob')));
    await assertFails(getDoc(doc(anon(), 'users/alice')));
  });

  it('a user cannot change their own status or roles', async () => {
    await assertFails(
      updateDoc(doc(alice(), 'users/alice'), { status: 'ACTIVE', platformRoles: ['SUPER_ADMIN'] }),
    );
  });
});

describe('internal data is never readable or writable from the client', () => {
  for (const path of ['memberships/m1', 'companies/co_a', 'productCosts/p1']) {
    it(`denies ${path}`, async () => {
      await assertFails(getDoc(doc(alice(), path)));
      await assertFails(setDoc(doc(alice(), path), { hacked: true }));
    });
  }

  it('cannot self-grant a membership (T22)', async () => {
    await assertFails(
      setDoc(doc(alice(), 'memberships/evil'), {
        userId: 'alice',
        companyId: 'co_b',
        roles: ['COMPANY_CEO'],
      }),
    );
  });
});

describe('public catalogue', () => {
  it('categories are public, read-only', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'categories/coffee')));
    await assertFails(setDoc(doc(alice(), 'categories/x'), { name: { en: 'X' } }));
  });

  it('only PUBLISHED products are visible, and only to signed-in users (T07)', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'products/p_pub')));
    await assertFails(getDoc(doc(alice(), 'products/p_draft')));
    await assertFails(getDoc(doc(anon(), 'products/p_pub')));
    await assertFails(updateDoc(doc(alice(), 'products/p_pub'), { retailPriceMinor: 1 }));
  });

  it('unknown collections are denied', async () => {
    await assertFails(getDoc(doc(alice(), 'orders/o1')));
    await assertFails(setDoc(doc(alice(), 'anything/x'), { a: 1 }));
  });

  it('marketing, CRM and moderation data is API-only', async () => {
    for (const path of [
      'vouchers/co1-SAVE10',
      'voucherUsage/v1-alice',
      'voucherRedemptions/chk1-co1',
      'adCampaigns/ad1',
      'adEvents/e1',
      'adClicks/c1',
      'adAttributions/a1',
      'adConversions/o1-p1',
      'leads/l1',
      'leadActivities/a1',
      'reports/r1',
    ]) {
      await assertFails(getDoc(doc(alice(), path)));
      await assertFails(setDoc(doc(alice(), path), { a: 1 }));
    }
  });

  it('AI data (sessions, usage, AI buyers, request logs) is API-only', async () => {
    for (const path of ['aiSessions/s1', 'aiUsage/co1-2027-01', 'aiBuyers/ab1', 'aiRequests/r1']) {
      await assertFails(getDoc(doc(alice(), path)));
      await assertFails(setDoc(doc(alice(), path), { a: 1 }));
    }
  });

  it('Education data (assignments, submissions, grades, rubrics, scenarios) is API-only', async () => {
    for (const path of [
      'assignments/a1',
      'submissions/s1',
      'submissionVersions/s1-v1',
      'grades/g1',
      'rubrics/c1',
      'scenarios/x1',
      'classSimulations/c1',
      'companyFinance/co1',
      'leaderboardSnapshots/c1-r1',
    ]) {
      await assertFails(getDoc(doc(alice(), path)));
      await assertFails(setDoc(doc(alice(), path), { a: 1 }));
    }
  });

  it('B2B data (RFQs, quotations, chats, notifications) is API-only', async () => {
    for (const path of [
      'rfqs/r1',
      'quotations/q1',
      'quotationVersions/q1-v1',
      'conversations/c1',
      'conversations/c1/messages/m1',
      'notifications/n1',
      'tradeDocuments/d1',
    ]) {
      await assertFails(getDoc(doc(alice(), path)));
      await assertFails(setDoc(doc(alice(), path), { a: 1 }));
    }
  });
});
