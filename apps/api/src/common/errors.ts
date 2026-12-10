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
  | 'INVALID_TRANSITION'
  | 'AI_QUOTA_EXCEEDED'
  | 'AI_UNAVAILABLE'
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
export const NotFound = (what = 'Resource') =>
  new AppError('NOT_FOUND', `${what} not found`, HttpStatus.NOT_FOUND);
export const Conflict = (msg: string, details?: unknown) =>
  new AppError('CONFLICT', msg, HttpStatus.CONFLICT, details);
export const Invalid = (msg: string, details?: unknown) =>
  new AppError('VALIDATION_FAILED', msg, HttpStatus.UNPROCESSABLE_ENTITY, details);
export const InvalidTransition = (from: string, to: string) =>
  new AppError(
    'INVALID_TRANSITION',
    `Cannot change status from ${from} to ${to}`,
    HttpStatus.CONFLICT,
  );

export const AiQuotaExceeded = (limit: number) =>
  new AppError(
    'AI_QUOTA_EXCEEDED',
    `The monthly AI quota (${limit} requests) has been used`,
    HttpStatus.TOO_MANY_REQUESTS,
    { limit },
  );
export const AiUnavailable = (msg = 'The AI service is temporarily unavailable') =>
  new AppError('AI_UNAVAILABLE', msg, HttpStatus.BAD_GATEWAY);
