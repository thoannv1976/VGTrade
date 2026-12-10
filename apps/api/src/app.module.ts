import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { APP_ENV, type AppEnv } from './config/env.js';
import { FirebaseModule } from './firebase/firebase.module.js';
import { HealthController } from './modules/health/health.controller.js';
import { MeController } from './modules/me/me.controller.js';

@Module({})
export class AppModule {
  static register(env: AppEnv): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [FirebaseModule, AuthModule],
      controllers: [HealthController, MeController],
      providers: [{ provide: APP_ENV, useValue: env }],
      exports: [APP_ENV],
    };
  }
}
