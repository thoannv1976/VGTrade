import { Injectable } from '@nestjs/common';
import { PLATFORM_ROLES, type PlatformRole } from '@vgtrade/types';
import { FirebaseService } from '../firebase/firebase.service.js';
import type { TokenVerifier, VerifiedToken } from './auth.types.js';

@Injectable()
export class FirebaseTokenVerifier implements TokenVerifier {
  constructor(private readonly firebase: FirebaseService) {}

  async verify(idToken: string): Promise<VerifiedToken> {
    // checkRevoked=true so suspended users / revoked sessions are cut off immediately.
    const decoded = await this.firebase.auth.verifyIdToken(idToken, true);
    const claimed: unknown = decoded['platformRoles'];
    const platformRoles = Array.isArray(claimed)
      ? (claimed.filter((r) => (PLATFORM_ROLES as readonly string[]).includes(r)) as PlatformRole[])
      : [];
    return {
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded['name'] === 'string' ? (decoded['name'] as string) : undefined,
      emailVerified: decoded.email_verified ?? false,
      platformRoles,
    };
  }
}
