import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { GrantMembershipSchema } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { MembershipsService } from './memberships.service.js';

@ApiTags('memberships')
@ApiBearerAuth()
@Controller()
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  /** Grant roles at a scope. Unknown emails get an invited account. */
  @Post('memberships')
  @ZodApiBody(GrantMembershipSchema)
  grant(@CurrentPrincipal() p: AuthenticatedPrincipal, @Body() body: unknown) {
    return this.memberships.grant(p, parse(GrantMembershipSchema, body));
  }

  @Delete('memberships/:id')
  revoke(@CurrentPrincipal() p: AuthenticatedPrincipal, @Param('id') id: string) {
    return this.memberships.revoke(p, id);
  }

  @Get('classes/:classId/members')
  members(@CurrentPrincipal() p: AuthenticatedPrincipal, @Param('classId') classId: string) {
    return this.memberships.listClassMembers(p, classId);
  }
}
