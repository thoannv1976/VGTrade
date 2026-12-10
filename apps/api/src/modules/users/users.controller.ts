import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PaginationQuerySchema, UpdateUserStatusSchema } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { CurrentPrincipal } from '../../auth/decorators.js';
import { Forbidden, NotFound } from '../../common/errors.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { UsersService } from './users.service.js';

@ApiTags('users')
@ApiBearerAuth()
@Controller()
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly authz: AuthorizationService,
  ) {}

  @Get('universities/:tenantId/users')
  async list(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('tenantId') tenantId: string,
    @Query() query: unknown,
  ) {
    this.authz.assert(p, 'users.read', { tenantId });
    const { limit, cursor } = parse(PaginationQuerySchema, query);
    return this.users.listByTenant(tenantId, limit, cursor);
  }

  @Get('users/:uid')
  async get(@CurrentPrincipal() p: AuthenticatedPrincipal, @Param('uid') uid: string) {
    const user = await this.users.get(uid);
    if (!user) throw NotFound('User');
    if (!this.users.canRead(p, user)) throw Forbidden();
    return user;
  }

  @Patch('users/:uid/status')
  @ZodApiBody(UpdateUserStatusSchema)
  async changeStatus(
    @CurrentPrincipal() p: AuthenticatedPrincipal,
    @Param('uid') uid: string,
    @Body() body: unknown,
  ) {
    const { status, reason } = parse(UpdateUserStatusSchema, body);
    return this.users.changeStatus(p, uid, status, reason);
  }
}
