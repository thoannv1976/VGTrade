import { Inject, Injectable } from '@nestjs/common';
import { PLATFORM_ROLES, type PlatformRole } from '@vgtrade/types';
import { APP_ENV, type AppEnv } from '../config/env.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import type { TokenVerifier, VerifiedToken } from './auth.types.js';

interface Session {
  checkedAt: number;
  /** Tokens issued by sign-ins before this moment were revoked. */
  validSince: number;
  disabled: boolean;
}

const STALE_LIMIT_MS = 5 * 60_000;
const MAX_SESSIONS = 20_000;

/**
 * Signature, expiry and audience are verified on every request. Asking Google whether the session
 * was revoked costs a network round trip (~250 ms), so for ordinary users that answer is reused
 * for AUTH_SESSION_CACHE_MS and then refreshed in the background. Platform staff are always
 * checked live. Suspending an account or removing a membership does not depend on this cache:
 * both are read from Firestore on every request.
 */
@Injectable()
export class FirebaseTokenVerifier implements TokenVerifier {
  private readonly sessions = new Map<string, Session>();

  constructor(
    private readonly firebase: FirebaseService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  async verify(idToken: string): Promise<VerifiedToken> {
    const decoded = await this.firebase.auth.verifyIdToken(idToken);
    const claimed: unknown = decoded['platformRoles'];
    const platformRoles = Array.isArray(claimed)
      ? (claimed.filter((r) => (PLATFORM_ROLES as readonly string[]).includes(r)) as PlatformRole[])
      : [];
    const s = await this.session(decoded.uid, platformRoles.length > 0);
    if (s.disabled || decoded.auth_time * 1000 < s.validSince) throw new Error('Session revoked');
    return {
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded['name'] === 'string' ? (decoded['name'] as string) : undefined,
      emailVerified: decoded.email_verified ?? false,
      platformRoles,
    };
  }

  private async session(uid: string, privileged: boolean): Promise<Session> {
    const known = this.sessions.get(uid);
    const age = known ? Date.now() - known.checkedAt : Infinity;
    if (!known || privileged || this.env.AUTH_SESSION_CACHE_MS === 0 || age > STALE_LIMIT_MS)
      return this.refresh(uid);
    if (age > this.env.AUTH_SESSION_CACHE_MS) {
      known.checkedAt = Date.now(); // one refresh at a time
      this.refresh(uid).catch(() => this.sessions.delete(uid));
    }
    return known;
  }

  private async refresh(uid: string): Promise<Session> {
    const u = await this.firebase.auth.getUser(uid);
    const s: Session = {
      checkedAt: Date.now(),
      validSince: u.tokensValidAfterTime ? new Date(u.tokensValidAfterTime).getTime() : 0,
      disabled: u.disabled,
    };
    this.sessions.delete(uid);
    this.sessions.set(uid, s);
    if (this.sessions.size > MAX_SESSIONS)
      this.sessions.delete(this.sessions.keys().next().value as string);
    return s;
  }
}
