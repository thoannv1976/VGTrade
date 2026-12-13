import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { AppEnv } from './config/env.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { requestIdMiddleware } from './common/request-id.middleware.js';

export const API_PREFIX = 'api/v1';

/** Shared HTTP configuration for main.ts and e2e tests. */
export function configureApp(app: INestApplication, env: AppEnv): INestApplication {
  // Student import files are sent as base64 JSON (≤ 2 MB file → ≈ 2.7 MB body).
  // Evidence files (≤ 5 MB, ≈ 6.7 MB as base64) are only accepted on the submission route.
  app.use(/^\/api\/v1\/assignments\/[^/]+\/my-submission\/files$/, json({ limit: '8mb' }));
  (app as NestExpressApplication).useBodyParser('json', { limit: '4mb' });
  (app as NestExpressApplication).set('trust proxy', 1); // Cloud Run front end → real client IP
  app.use(requestIdMiddleware);
  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });

  if (env.NODE_ENV === 'production' && !env.ENABLE_API_DOCS) return app;
  const config = new DocumentBuilder()
    .setTitle('VGTrade API')
    .setDescription('Vietnam Global Trade Marketplace – REST API v1')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config));
  return app;
}
