import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { AppEnv } from './config/env.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { requestIdMiddleware } from './common/request-id.middleware.js';

export const API_PREFIX = 'api/v1';

/** Shared HTTP configuration for main.ts and e2e tests. */
export function configureApp(app: INestApplication, env: AppEnv): INestApplication {
  app.use(requestIdMiddleware);
  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });

  const config = new DocumentBuilder()
    .setTitle('VGTrade API')
    .setDescription('Vietnam Global Trade Marketplace – REST API v1')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config));
  return app;
}
