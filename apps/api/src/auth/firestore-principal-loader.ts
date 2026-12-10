import { Injectable } from '@nestjs/common';
import type { MembershipLike } from '@vgtrade/permissions';
import type { AccountStatus } from '@vgtrade/types';
import { FirebaseService } from '../firebase/firebase.service.js';
import type { AuthenticatedPrincipal, PrincipalLoader, VerifiedToken } from './auth.types.js';

@Injectable()
export class FirestorePrincipalLoader implements PrincipalLoader {
  constructor(private readonly firebase: FirebaseService) {}

  async load(token: VerifiedToken): Promise<AuthenticatedPrincipal> {
    const db = this.firebase.firestore;
    const [userSnap, membershipSnap] = await Promise.all([
      db.collection('users').doc(token.uid).get(),
      db
        .collection('memberships')
        .where('userId', '==', token.uid)
        .where('status', '==', 'ACTIVE')
        .limit(200)
        .get(),
    ]);

    // A signed-in user without a profile has not been onboarded yet.
    const status = (userSnap.get('status') as AccountStatus | undefined) ?? 'PENDING_VERIFICATION';

    return {
      uid: token.uid,
      email: token.email,
      name: token.name,
      hasProfile: userSnap.exists,
      emailVerified: token.emailVerified,
      status,
      platformRoles: token.platformRoles,
      memberships: membershipSnap.docs.map((d) => ({ id: d.id, ...(d.data() as MembershipLike) })),
    };
  }
}
