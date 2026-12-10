import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AllowInactive, CurrentPrincipal } from '../../auth/decorators.js';

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  /** Current user profile summary – allowed before activation so the web app can onboard. */
  @AllowInactive()
  @Get()
  me(@CurrentPrincipal() p: AuthenticatedPrincipal) {
    return {
      uid: p.uid,
      email: p.email,
      emailVerified: p.emailVerified,
      status: p.status,
      platformRoles: p.platformRoles ?? [],
      membershipCount: p.memberships.length,
    };
  }
}
