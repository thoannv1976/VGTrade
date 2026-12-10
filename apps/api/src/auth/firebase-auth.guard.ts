import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError, Unauthenticated } from '../common/errors.js';
import {
  PRINCIPAL_LOADER,
  type PrincipalLoader,
  TOKEN_VERIFIER,
  type TokenVerifier,
} from './auth.types.js';
import { ALLOW_INACTIVE, IS_PUBLIC } from './decorators.js';

/**
 * Global guard (SEC01): every route requires a valid Firebase ID token unless marked @Public().
 * Suspended/archived accounts are rejected on every request (SEC16).
 */
@Injectable()
export class FirebaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(TOKEN_VERIFIER) private readonly verifier: TokenVerifier,
    @Inject(PRINCIPAL_LOADER) private readonly loader: PrincipalLoader,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request & { principal?: unknown }>();
    const header = req.header('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match?.[1]) throw Unauthenticated();

    let token;
    try {
      token = await this.verifier.verify(match[1]);
    } catch {
      throw Unauthenticated('Invalid or expired token');
    }

    const principal = await this.loader.load(token);
    if (principal.status === 'SUSPENDED' || principal.status === 'ARCHIVED') {
      throw new AppError('ACCOUNT_INACTIVE', 'Account is not active', HttpStatus.FORBIDDEN);
    }
    const allowInactive = this.reflector.getAllAndOverride<boolean>(ALLOW_INACTIVE, targets);
    if (principal.status !== 'ACTIVE' && !allowInactive) {
      throw new AppError('ACCOUNT_INACTIVE', 'Account is not active yet', HttpStatus.FORBIDDEN);
    }

    req.principal = principal;
    return true;
  }
}
