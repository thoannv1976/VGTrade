import { Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../../auth/decorators.js';
import { MaintenanceService } from './maintenance.service.js';

/** Called by Cloud Scheduler with a Google-signed OIDC token – not by users. */
@ApiExcludeController()
@Controller('internal/jobs')
export class JobsController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Public()
  @Post('maintenance')
  @HttpCode(200)
  async run(@Headers('authorization') authorization?: string) {
    await this.maintenance.assertScheduler(authorization);
    return this.maintenance.run();
  }
}
