import { Injectable } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import { ACCOUNT_TRANSITIONS, type AccountStatus, canTransition } from '@vgtrade/types';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { Forbidden, Invalid, InvalidTransition, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';

export interface UserDoc {
  email: string;
  fullName: string;
  status: AccountStatus;
  platformRoles: string[];
  tenantIds: string[];
  /** student id per university: { [tenantId]: "K65SV001" } */
  studentIds?: Record<string, string>;
  preferredLanguage?: string;
  activatedAt?: unknown;
}

export interface EnsureUserResult {
  uid: string;
  created: boolean;
  status: AccountStatus;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly audit: AuditService,
  ) {}

  private get users() {
    return this.firebase.firestore.collection('users');
  }

  async get(uid: string): Promise<(UserDoc & { id: string }) | null> {
    const snap = await this.users.doc(uid).get();
    return snap.exists ? withId(snap.id, snap.data() as UserDoc) : null;
  }

  /**
   * First sign-in / activation. Creates the profile when missing and moves INVITED or
   * PENDING_VERIFICATION accounts to ACTIVE once the email address is verified.
   */
  async activate(p: AuthenticatedPrincipal) {
    const ref = this.users.doc(p.uid);
    const result = await this.firebase.firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.data() as UserDoc | undefined;
      const target: AccountStatus = p.emailVerified ? 'ACTIVE' : 'PENDING_VERIFICATION';
      if (!current) {
        tx.set(ref, {
          email: (p.email ?? '').toLowerCase(),
          fullName: p.name ?? (p.email ?? 'User').split('@')[0],
          status: target,
          platformRoles: p.platformRoles ?? [],
          tenantIds: [],
          createdAt: serverNow(),
          updatedAt: serverNow(),
          ...(target === 'ACTIVE' ? { activatedAt: serverNow() } : {}),
        });
        return { from: null, to: target };
      }
      if (current.status === 'ACTIVE' || current.status === target)
        return { from: current.status, to: current.status };
      if (!canTransition(ACCOUNT_TRANSITIONS, current.status, target)) {
        return { from: current.status, to: current.status };
      }
      tx.update(ref, {
        status: target,
        updatedAt: serverNow(),
        ...(target === 'ACTIVE' ? { activatedAt: serverNow() } : {}),
      });
      return { from: current.status, to: target };
    });
    if (result.from !== result.to) {
      await this.audit.log({
        actorUid: p.uid,
        action: 'user.activated',
        targetType: 'user',
        targetId: p.uid,
        details: result,
      });
    }
    return { status: result.to };
  }

  async updateMe(uid: string, patch: { fullName?: string; preferredLanguage?: string }) {
    await this.users.doc(uid).update({ ...patch, updatedAt: serverNow() });
    return this.get(uid);
  }

  /**
   * Find or create an account for an invited person (lecturer adds a member, student import).
   * Never overwrites an existing person's profile.
   */
  async ensureInvitedUser(input: {
    email: string;
    fullName?: string;
    tenantId: string;
    studentId?: string;
  }): Promise<EnsureUserResult> {
    const email = input.email.toLowerCase();
    let uid: string;
    let created = false;
    try {
      uid = (await this.firebase.auth.getUserByEmail(email)).uid;
    } catch (err) {
      if ((err as { code?: string }).code !== 'auth/user-not-found') throw err;
      try {
        const rec = await this.firebase.auth.createUser({
          email,
          displayName: input.fullName,
          emailVerified: false,
        });
        uid = rec.uid;
        created = true;
      } catch (e) {
        if ((e as { code?: string }).code !== 'auth/email-already-exists') throw e;
        uid = (await this.firebase.auth.getUserByEmail(email)).uid; // lost a race
      }
    }

    const ref = this.users.doc(uid);
    const status = await this.firebase.firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        tx.set(ref, {
          email,
          fullName: input.fullName ?? email.split('@')[0],
          status: 'INVITED',
          platformRoles: [],
          tenantIds: [input.tenantId],
          ...(input.studentId ? { studentIds: { [input.tenantId]: input.studentId } } : {}),
          createdAt: serverNow(),
          updatedAt: serverNow(),
        });
        return 'INVITED' as AccountStatus;
      }
      const data = snap.data() as UserDoc;
      const update: Record<string, unknown> = {
        tenantIds: FieldValue.arrayUnion(input.tenantId),
        updatedAt: serverNow(),
      };
      if (input.studentId && !data.studentIds?.[input.tenantId]) {
        update[`studentIds.${input.tenantId}`] = input.studentId;
      }
      tx.update(ref, update);
      return data.status;
    });
    return { uid, created, status };
  }

  async addTenant(uid: string, tenantId: string): Promise<void> {
    await this.users
      .doc(uid)
      .update({ tenantIds: FieldValue.arrayUnion(tenantId), updatedAt: serverNow() });
  }

  async listByTenant(tenantId: string, limit: number, cursor?: string) {
    let q = this.users
      .where('tenantIds', 'array-contains', tenantId)
      .orderBy('__name__')
      .limit(limit);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.get();
    const items = snap.docs.map((d) => withId(d.id, d.data()));
    return { items, nextCursor: snap.size === limit ? snap.docs[snap.size - 1]?.id : undefined };
  }

  /** Can the actor administer this user? Platform users.manage, or users.manage on every tenant of the user. */
  canManage(actor: AuthenticatedPrincipal, target: UserDoc): boolean {
    if (can(actor, 'users.manage', {})) return true;
    if (target.platformRoles?.length) return false; // only platform admins touch platform staff
    if (!target.tenantIds?.length) return false;
    return target.tenantIds.every((tenantId) => can(actor, 'users.manage', { tenantId }));
  }

  canRead(actor: AuthenticatedPrincipal, target: UserDoc & { id: string }): boolean {
    if (actor.uid === target.id) return true;
    if (can(actor, 'users.read', {})) return true;
    return (target.tenantIds ?? []).some((tenantId) => can(actor, 'users.read', { tenantId }));
  }

  /** Lifecycle change with side effects in Firebase Auth (SEC16). */
  async changeStatus(
    actor: AuthenticatedPrincipal,
    uid: string,
    to: AccountStatus,
    reason?: string,
  ) {
    if (uid === actor.uid) throw Invalid('You cannot change your own account status');
    const target = await this.get(uid);
    if (!target) throw NotFound('User');
    if (!this.canManage(actor, target)) throw Forbidden();
    if (target.status === to) return target;
    if (!canTransition(ACCOUNT_TRANSITIONS, target.status, to))
      throw InvalidTransition(target.status, to);

    await this.users
      .doc(uid)
      .update({ status: to, statusReason: reason ?? null, updatedAt: serverNow() });
    if (to === 'SUSPENDED' || to === 'ARCHIVED') {
      await this.firebase.auth.updateUser(uid, { disabled: true });
      await this.firebase.auth.revokeRefreshTokens(uid);
    } else if (to === 'ACTIVE') {
      await this.firebase.auth.updateUser(uid, { disabled: false });
    }
    await this.audit.log({
      actorUid: actor.uid,
      action: 'user.status_changed',
      targetType: 'user',
      targetId: uid,
      scope: target.tenantIds?.[0] ? { tenantId: target.tenantIds[0] } : undefined,
      details: { from: target.status, to, reason: reason ?? null },
    });
    return this.get(uid);
  }

  async recordLogin(uid: string, meta: { ip?: string; userAgent?: string }) {
    await this.firebase.firestore.collection('loginEvents').add({
      uid,
      ip: meta.ip ?? null,
      userAgent: (meta.userAgent ?? '').slice(0, 300),
      at: serverNow(),
    });
  }

  async loginHistory(uid: string, limit = 20) {
    const snap = await this.firebase.firestore
      .collection('loginEvents')
      .where('uid', '==', uid)
      .orderBy('at', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }
}
