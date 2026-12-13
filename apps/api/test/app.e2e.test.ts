import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.factory.js';
import {
  type AuthenticatedPrincipal,
  PRINCIPAL_LOADER,
  type PrincipalLoader,
  TOKEN_VERIFIER,
  type TokenVerifier,
  type VerifiedToken,
} from '../src/auth/auth.types.js';
import { loadEnv } from '../src/config/env.js';

const statuses: Record<string, AuthenticatedPrincipal['status']> = {
  'token-active': 'ACTIVE',
  'token-suspended': 'SUSPENDED',
  'token-pending': 'PENDING_VERIFICATION',
};

const fakeVerifier: TokenVerifier = {
  async verify(idToken: string): Promise<VerifiedToken> {
    if (!(idToken in statuses)) throw new Error('bad token');
    return {
      uid: idToken,
      email: `${idToken}@example.test`,
      emailVerified: true,
      platformRoles: [],
    };
  },
};

const fakeLoader: PrincipalLoader = {
  async load(token) {
    return { ...token, status: statuses[token.uid]!, hasProfile: false, memberships: [] };
  },
};

describe('API foundation (e2e)', () => {
  let app: INestApplication;
  const env = loadEnv({ FIREBASE_PROJECT_ID: 'demo-vgtrade' });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.register(env)] })
      .overrideProvider(TOKEN_VERIFIER)
      .useValue(fakeVerifier)
      .overrideProvider(PRINCIPAL_LOADER)
      .useValue(fakeLoader)
      .compile();
    app = configureApp(moduleRef.createNestApplication(), env);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /health is public, reports TRAINING mode and returns a request id', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', mode: 'TRAINING', liveModeEnabled: false });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('GET /me without token -> 401 standard error shape', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('GET /me with invalid token -> 401', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', 'Bearer forged')
      .expect(401);
  });

  it('GET /me with active user -> 200', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', 'Bearer token-active')
      .expect(200);
    expect(res.body).toMatchObject({ uid: 'token-active', status: 'ACTIVE' });
  });

  it('suspended account is rejected on every request (SEC16)', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', 'Bearer token-suspended')
      .expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('pending account may read /me for onboarding', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', 'Bearer token-pending')
      .expect(200);
    expect(res.body.status).toBe('PENDING_VERIFICATION');
  });

  it('unknown route -> 404 is still authenticated-first and well formed', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/does-not-exist').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('serves the OpenAPI document', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(res.body.paths).toHaveProperty('/api/v1/health');
  });
});

describe('rate limit (SEC09)', () => {
  it('is per verified user, so people behind one campus address do not block each other', async () => {
    const env = loadEnv({ FIREBASE_PROJECT_ID: 'demo-vgtrade', RATE_LIMIT_PER_MINUTE: '3' });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.register(env)] })
      .overrideProvider(TOKEN_VERIFIER)
      .useValue(fakeVerifier)
      .overrideProvider(PRINCIPAL_LOADER)
      .useValue(fakeLoader)
      .compile();
    const limited = configureApp(moduleRef.createNestApplication(), env);
    await limited.init();
    const me = (token: string) =>
      request(limited.getHttpServer()).get('/api/v1/me').set('Authorization', `Bearer ${token}`);
    for (let i = 0; i < 3; i++) await me('token-active').expect(200);
    await me('token-active').expect(429);
    await me('token-pending').expect(200); // same address, other person
    for (let i = 0; i < 3; i++)
      await request(limited.getHttpServer()).get('/api/v1/health').expect(200);
    await request(limited.getHttpServer()).get('/api/v1/health').expect(429);
    await limited.close();
  });
});

describe('environment guard (SEC05)', () => {
  it('refuses LIVE mode unless explicitly enabled', () => {
    expect(() => loadEnv({ APP_MODE: 'LIVE' })).toThrow(/LIVE_MODE_ENABLED/);
    expect(loadEnv({ APP_MODE: 'LIVE', LIVE_MODE_ENABLED: 'true' }).APP_MODE).toBe('LIVE');
    expect(loadEnv({}).APP_MODE).toBe('TRAINING');
  });
});
