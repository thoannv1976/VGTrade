import { Injectable } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import type { PlatformRole } from '@vgtrade/types';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';

@Injectable()
export class AdminService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Platform roles live in Firebase custom claims (small & stable) and are mirrored on the
   * user profile for listing. Only a SUPER_ADMIN may grant or remove SUPER_ADMIN.
   */
  async setPlatformRoles(p: AuthenticatedPrincipal, uid: string, roles: PlatformRole[]) {
    this.authz.assert(p, 'roles.manage', {});
    if (uid === p.uid) throw Invalid('You cannot change your own platform roles');
    const userRef = this.firebase.firestore.collection('users').doc(uid);
    const snap = await userRef.get();
    if (!snap.exists) throw NotFound('User');
    const before = (snap.get('platformRoles') as PlatformRole[] | undefined) ?? [];
    const touchesSuper = before.includes('SUPER_ADMIN') !== roles.includes('SUPER_ADMIN');
    if (touchesSuper && !(p.platformRoles ?? []).includes('SUPER_ADMIN')) {
      throw Forbidden('Only a SUPER_ADMIN can grant or remove SUPER_ADMIN');
    }
    const unique = [...new Set(roles)];
    const current = (await this.firebase.auth.getUser(uid)).customClaims ?? {};
    await this.firebase.auth.setCustomUserClaims(uid, { ...current, platformRoles: unique });
    await this.firebase.auth.revokeRefreshTokens(uid); // force a fresh token with the new claims
    await userRef.update({ platformRoles: unique, updatedAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'platform_roles.set',
      targetType: 'user',
      targetId: uid,
      details: { before, after: unique },
    });
    return { uid, platformRoles: unique };
  }

  async auditLogs(p: AuthenticatedPrincipal, tenantId?: string, limit = 50) {
    let q: FirebaseFirestore.Query = this.firebase.firestore.collection('auditLogs');
    if (tenantId) {
      this.authz.assert(p, 'audit.read', { tenantId });
      q = q.where('tenantId', '==', tenantId);
    } else if (!can(p, 'audit.read', {})) {
      throw Forbidden();
    }
    const snap = await q.orderBy('at', 'desc').limit(Math.min(limit, 200)).get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }
}
