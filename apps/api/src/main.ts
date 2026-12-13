import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.factory.js';
import { CloudLogger } from './common/cloud-logger.js';
import { loadEnv } from './config/env.js';

async function bootstrap(): Promise<void> {
  try {
    process.loadEnvFile('.env'); // local development only; Cloud Run injects env vars
  } catch {
    // no .env file
  }
  const env = loadEnv();
  if (env.FIREBASE_PROJECT_ID.startsWith('demo-')) {
    // demo-* projects can only talk to the local emulators (ports from firebase.json)
    process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9098';
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8085';
    process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= '127.0.0.1:9198';
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env), {
    rawBody: true,
    ...(env.NODE_ENV === 'production' ? { logger: new CloudLogger() } : {}),
  });
  configureApp(app, env);
  app.enableShutdownHooks();
  await app.listen(env.PORT, '0.0.0.0');
  console.warn(
    `VGTrade API (${env.APP_MODE}) listening on :${env.PORT}/api/v1 – docs at /api/docs`,
  );
}

void bootstrap();
