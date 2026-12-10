import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AuthenticatedPrincipal } from './auth.types.js';

export const IS_PUBLIC = 'vgtrade:isPublic';
export const ALLOW_INACTIVE = 'vgtrade:allowInactive';

/** Route needs no authentication. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Authenticated but account may be not-yet-ACTIVE (e.g. GET /me during onboarding). */
export const AllowInactive = () => SetMetadata(ALLOW_INACTIVE, true);

export const CurrentPrincipal = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthenticatedPrincipal =>
    ctx.switchToHttp().getRequest<{ principal: AuthenticatedPrincipal }>().principal,
);
