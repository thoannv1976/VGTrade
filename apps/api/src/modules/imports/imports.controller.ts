import { Body, Controller, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ImportFileSchema } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { ImportsService } from './imports.service.js';

@ApiTags('imports')
@ApiBearerAuth()
@Controller('classes/:classId/students/import')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  /** Upload .csv/.xlsx (base64) → per-row validation result. Nothing is written except the job. */
  @Post('preview')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ZodApiBody(ImportFileSchema)
  preview(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('classId') classId: string,
    @Body() body: unknown,
  ) {
    const { fileName, contentBase64 } = parse(ImportFileSchema, body);
    return this.imports.preview(p, classId, fileName, contentBase64);
  }

  @Post(':jobId/commit')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  commit(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('classId') classId: string,
    @Param('jobId') jobId: string,
  ) {
    return this.imports.commit(p, classId, jobId);
  }
}
