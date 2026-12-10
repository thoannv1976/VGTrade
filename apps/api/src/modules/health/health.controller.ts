import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { APP_ENV, type AppEnv } from '../../config/env.js';
import { Public } from '../../auth/decorators.js';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  @Public()
  @Get()
  health() {
    return {
      status: 'ok',
      service: 'vgtrade-api',
      mode: this.env.APP_MODE,
      liveModeEnabled: this.env.LIVE_MODE_ENABLED,
      time: new Date().toISOString(),
    };
  }
}
