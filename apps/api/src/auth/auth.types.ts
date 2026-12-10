import type { MembershipLike, Principal } from '@vgtrade/permissions';
import type { PlatformRole } from '@vgtrade/types';

export interface VerifiedToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
  platformRoles: PlatformRole[];
}

export interface AuthenticatedPrincipal extends Principal {
  email?: string;
  emailVerified: boolean;
  memberships: (MembershipLike & { id: string })[];
}

/** Verifies a Firebase ID token (including revocation). Throws on invalid tokens. */
export interface TokenVerifier {
  verify(idToken: string): Promise<VerifiedToken>;
}

/** Loads account status and active memberships for a verified user. */
export interface PrincipalLoader {
  load(token: VerifiedToken): Promise<AuthenticatedPrincipal>;
}

export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');
export const PRINCIPAL_LOADER = Symbol('PRINCIPAL_LOADER');
