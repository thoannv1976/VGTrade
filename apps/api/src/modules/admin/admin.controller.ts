import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SetPlatformRolesSchema } from '@vgtrade/validation';
import { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { AdminService } from './admin.service.js';

const AuditQuery = z.object({
  tenantId: z.string().max(128).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

@ApiTags('admin')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Put('users/:uid/platform-roles')
  @ZodApiBody(SetPlatformRolesSchema)
  setPlatformRoles(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('uid') uid: string,
    @Body() body: unknown,
  ) {
    return this.admin.setPlatformRoles(p, uid, parse(SetPlatformRolesSchema, body).roles);
  }

  @Get('audit-logs')
  auditLogs(@CurrentPrincipal() p: AuthenticatedPrincipal, @Query() query: unknown) {
    const { tenantId, limit } = parse(AuditQuery, query);
    return this.admin.auditLogs(p, tenantId, limit);
  }
}
