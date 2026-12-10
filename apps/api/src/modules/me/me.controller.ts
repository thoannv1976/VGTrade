import { Body, Controller, Get, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UpdateMeSchema } from '@vgtrade/validation';
import type { Request } from 'express';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AllowInactive, CurrentPrincipal } from '../../auth/decorators.js';
import { parse, ZodApiBody } from '../../common/zod.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import { UsersService } from '../users/users.service.js';

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(
    private readonly users: UsersService,
    private readonly memberships: MembershipsService,
  ) {}

  /** Current user summary – allowed before activation so the web app can onboard. */
  @AllowInactive()
  @Get()
  async me(@CurrentPrincipal() p: AuthenticatedPrincipal) {
    const profile = p.hasProfile ? await this.users.get(p.uid) : null;
    return {
      uid: p.uid,
      email: p.email,
      emailVerified: p.emailVerified,
      status: p.status,
      hasProfile: p.hasProfile,
      fullName: profile?.fullName ?? p.name ?? null,
      preferredLanguage: profile?.preferredLanguage ?? null,
      platformRoles: p.platformRoles ?? [],
      membershipCount: p.memberships.length,
    };
  }

  /** Create profile on first sign-in / activate an invited account once the email is verified. */
  @AllowInactive()
  @Post('activate')
  activate(@CurrentPrincipal() p: AuthenticatedPrincipal) {
    return this.users.activate(p);
  }

  @Patch()
  @ZodApiBody(UpdateMeSchema)
  update(@CurrentPrincipal() p: AuthenticatedPrincipal, @Body() body: unknown) {
    return this.users.updateMe(p.uid, parse(UpdateMeSchema, body));
  }

  /** Scopes the current user can act in, with display names (T03). */
  @Get('memberships')
  myMemberships(@CurrentPrincipal() p: AuthenticatedPrincipal) {
    return this.memberships.describeForUser(p);
  }

  @AllowInactive()
  @Post('login-events')
  async loginEvent(@CurrentPrincipal() p: AuthenticatedPrincipal, @Req() req: Request) {
    await this.users.recordLogin(p.uid, { ip: req.ip, userAgent: req.header('user-agent') });
    return { ok: true };
  }

  @Get('login-events')
  loginHistory(@CurrentPrincipal() p: AuthenticatedPrincipal) {
    return this.users.loginHistory(p.uid);
  }
}
