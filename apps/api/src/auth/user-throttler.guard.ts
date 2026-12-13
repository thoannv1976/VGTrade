import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * SEC09 rate limit per signed-in user, so a class sharing one campus IP address does not block
 * itself. Requests without a verified user (public routes) are limited per client IP. Must run
 * AFTER FirebaseAuthGuard: the user id comes from the verified token, never from the request.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: {
    ip?: string;
    principal?: { uid: string };
  }): Promise<string> {
    return req.principal ? `u:${req.principal.uid}` : `ip:${req.ip ?? ''}`;
  }
}
