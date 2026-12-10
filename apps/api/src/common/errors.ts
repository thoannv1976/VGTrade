import { HttpException, HttpStatus } from '@nestjs/common';

export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'LIVE_MODE_DISABLED'
  | 'ACCOUNT_INACTIVE'
  | 'INTERNAL';

/** Domain error carrying a stable machine-readable code. */
export class AppError extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    status: HttpStatus,
    public readonly details?: unknown,
  ) {
    super({ code, message, details }, status);
  }
}

export const Unauthenticated = (msg = 'Authentication required') =>
  new AppError('UNAUTHENTICATED', msg, HttpStatus.UNAUTHORIZED);
export const Forbidden = (msg = 'You do not have permission to perform this action') =>
  new AppError('FORBIDDEN', msg, HttpStatus.FORBIDDEN);
