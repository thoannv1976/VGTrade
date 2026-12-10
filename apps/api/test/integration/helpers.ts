import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.factory.js';
import { loadEnv } from '../../src/config/env.js';

export const PROJECT_ID = 'demo-vgtrade';
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST;
export const PASSWORD = 'Test-Passw0rd!';

if (!AUTH_HOST || !FS_HOST) {
  throw new Error('Integration tests must run inside `firebase emulators:exec` (pnpm test:int)');
}

export function adminAuth() {
  const app = getApps()[0] ?? initializeApp({ projectId: PROJECT_ID });
  return getAuth(app);
}

export async function resetEmulators(): Promise<void> {
  await fetch(
    `http://${FS_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT_ID}/accounts`, {
    method: 'DELETE',
  });
}

export async function createApp(): Promise<INestApplication> {
  const env = loadEnv({
    FIREBASE_PROJECT_ID: PROJECT_ID,
    RATE_LIMIT_PER_MINUTE: '100000',
    SEARCH_CACHE_TTL_MS: '0',
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register(env)],
  }).compile();
  const app = configureApp(moduleRef.createNestApplication({ rawBody: true }), env);
  await app.init();
  return app;
}

/** Create a sign-in capable account directly in the Auth emulator. */
export async function createAuthUser(
  email: string,
  opts: { emailVerified?: boolean; name?: string } = {},
) {
  const rec = await adminAuth().createUser({
    email,
    password: PASSWORD,
    emailVerified: opts.emailVerified ?? true,
    displayName: opts.name,
  });
  return rec.uid;
}

export async function signIn(email: string, password = PASSWORD): Promise<string> {
  const res = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const body = (await res.json()) as { idToken?: string; error?: { message: string } };
  if (!body.idToken) throw new Error(`signIn ${email} failed: ${body.error?.message}`);
  return body.idToken;
}

export type Api = ReturnType<typeof api>;

/** Thin supertest wrapper bound to one bearer token. */
export function api(app: INestApplication, token?: string) {
  const server = app.getHttpServer();
  const auth = (r: request.Test) => (token ? r.set('Authorization', `Bearer ${token}`) : r);
  return {
    get: (url: string) => auth(request(server).get(`/api/v1${url}`)),
    post: (url: string, body?: object) =>
      auth(request(server).post(`/api/v1${url}`)).send(body ?? {}),
    patch: (url: string, body?: object) =>
      auth(request(server).patch(`/api/v1${url}`)).send(body ?? {}),
    put: (url: string, body?: object) =>
      auth(request(server).put(`/api/v1${url}`)).send(body ?? {}),
    delete: (url: string) => auth(request(server).delete(`/api/v1${url}`)),
  };
}

/** Sign up through the real flow: account + /me/activate. Returns a fresh token. */
export async function activatedUser(app: INestApplication, email: string, name?: string) {
  const uid =
    (
      await adminAuth()
        .getUserByEmail(email)
        .catch(() => null)
    )?.uid ?? (await createAuthUser(email, { name }));
  await adminAuth().updateUser(uid, { password: PASSWORD, emailVerified: true });
  let token = await signIn(email);
  await api(app, token).post('/me/activate').expect(201);
  token = await signIn(email);
  return { uid, token };
}

export async function makeSuperAdmin(app: INestApplication, email: string) {
  const uid = await createAuthUser(email, { name: 'Super Admin' });
  await adminAuth().setCustomUserClaims(uid, { platformRoles: ['SUPER_ADMIN'] });
  const token = await signIn(email);
  await api(app, token).post('/me/activate').expect(201);
  return { uid, token };
}

export function csvBase64(rows: string[][]): string {
  const text = rows
    .map((r) => r.map((c) => (/[",;\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(','))
    .join('\n');
  return Buffer.from('﻿' + text, 'utf8').toString('base64');
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
