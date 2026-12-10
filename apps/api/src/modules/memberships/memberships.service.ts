import { Injectable } from '@nestjs/common';
import { allowedScopesForRole, can, type Permission } from '@vgtrade/permissions';
import type { ResourceScope, Role, ScopeType } from '@vgtrade/types';
import type { GrantMembershipInput } from '@vgtrade/validation';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { chunk, serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { UsersService } from '../users/users.service.js';

type GrantableRole = GrantMembershipInput['roles'][number];

/**
 * Which permission the ACTOR needs (on the target scope) to grant or revoke a role.
 * This is what prevents privilege escalation: e.g. a lecturer (class.manage) can add
 * students and TAs, but only a university/faculty admin (classes.manage) can add lecturers.
 */
export const ROLE_GRANT_PERMISSION: Record<GrantableRole, Permission> = {
  UNIVERSITY_ADMIN: 'tenants.manage',
  FACULTY_ADMIN: 'faculties.manage',
  LECTURER: 'classes.manage',
  TEACHING_ASSISTANT: 'class.manage',
  STUDENT: 'class.manage',
};

export interface MembershipDoc {
  userId: string;
  scopeType: ScopeType;
  scopeId: string;
  tenantId: string;
  facultyId?: string | null;
  classId?: string | null;
  companyId?: string | null;
  roles: Role[];
  grantedPermissions: Permission[];
  revokedPermissions: Permission[];
  mode: 'TRAINING' | 'LIVE';
  status: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
}

export function membershipId(scopeType: ScopeType, scopeId: string, uid: string): string {
  return `${scopeType.toLowerCase()}-${scopeId}-${uid}`;
}

@Injectable()
export class MembershipsService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly authz: AuthorizationService,
    private readonly tenancy: TenancyService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  private get col() {
    return this.firebase.firestore.collection('memberships');
  }

  /** Load the scope from the database – the request only names it. */
  async resolveScope(scopeType: 'UNIVERSITY' | 'FACULTY' | 'CLASS', scopeId: string) {
    if (scopeType === 'UNIVERSITY')
      return this.tenancy.universityScope(scopeId) as Promise<ResourceScope & { tenantId: string }>;
    if (scopeType === 'FACULTY') return this.tenancy.facultyScope(scopeId);
    return this.tenancy.classScope(await this.tenancy.getClass(scopeId));
  }

  assertCanGrant(
    p: AuthenticatedPrincipal,
    roles: readonly GrantableRole[],
    scopeType: ScopeType,
    scope: ResourceScope,
  ) {
    for (const role of roles) {
      if (!allowedScopesForRole(role).includes(scopeType)) {
        throw Invalid(`Role ${role} cannot be held at ${scopeType} scope`);
      }
      if (!can(p, ROLE_GRANT_PERMISSION[role], scope)) {
        throw Forbidden(`You cannot grant or revoke role ${role} here`);
      }
    }
  }

  async grant(p: AuthenticatedPrincipal, input: GrantMembershipInput) {
    const scope = await this.resolveScope(input.scopeType, input.scopeId);
    this.assertCanGrant(p, input.roles, input.scopeType, scope);

    let uid: string;
    if (input.userId) {
      const user = await this.users.get(input.userId);
      if (!user) throw NotFound('User');
      uid = user.id;
      await this.users.addTenant(uid, scope.tenantId);
    } else {
      uid = (
        await this.users.ensureInvitedUser({
          email: input.email!,
          fullName: input.fullName,
          tenantId: scope.tenantId,
        })
      ).uid;
    }

    const doc = await this.upsert(p.uid, uid, input.scopeType, input.scopeId, scope, input.roles);
    await this.audit.log({
      actorUid: p.uid,
      action: 'membership.granted',
      targetType: 'membership',
      targetId: doc.id,
      scope,
      details: { userId: uid, roles: input.roles, scopeType: input.scopeType },
    });
    if (scope.classId && input.roles.includes('STUDENT'))
      await this.tenancy.refreshStudentCount(scope.classId);
    return doc;
  }

  /** Idempotent: one membership document per (user, scope); roles are merged. */
  async upsert(
    actorUid: string,
    uid: string,
    scopeType: ScopeType,
    scopeId: string,
    scope: ResourceScope & { tenantId: string },
    roles: Role[],
  ) {
    const ref = this.col.doc(membershipId(scopeType, scopeId, uid));
    await this.firebase.firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const existing = snap.data() as MembershipDoc | undefined;
      const merged =
        existing && existing.status === 'ACTIVE'
          ? [...new Set([...existing.roles, ...roles])]
          : [...new Set(roles)];
      tx.set(
        ref,
        {
          userId: uid,
          scopeType,
          scopeId,
          tenantId: scope.tenantId,
          facultyId: scope.facultyId ?? null,
          classId: scope.classId ?? null,
          companyId: scope.companyId ?? null,
          roles: merged,
          grantedPermissions: existing?.grantedPermissions ?? [],
          revokedPermissions: existing?.revokedPermissions ?? [],
          mode: scope.mode ?? 'TRAINING',
          status: 'ACTIVE',
          updatedAt: serverNow(),
          updatedBy: actorUid,
          ...(existing ? {} : { createdAt: serverNow(), createdBy: actorUid }),
        },
        { merge: false },
      );
    });
    return withId(ref.id, (await ref.get()).data() as MembershipDoc);
  }

  async revoke(p: AuthenticatedPrincipal, id: string) {
    const ref = this.col.doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw NotFound('Membership');
    const m = snap.data() as MembershipDoc;
    const scope: ResourceScope = {
      tenantId: m.tenantId,
      facultyId: m.facultyId ?? undefined,
      classId: m.classId ?? undefined,
      companyId: m.companyId ?? undefined,
      mode: m.mode,
    };
    const grantable = m.roles.filter((r): r is GrantableRole => r in ROLE_GRANT_PERMISSION);
    if (grantable.length !== m.roles.length)
      throw Forbidden('This membership is managed elsewhere');
    this.assertCanGrant(p, grantable, m.scopeType, scope);
    if (m.status === 'REVOKED') return withId(id, m);

    await ref.update({
      status: 'REVOKED',
      revokedAt: serverNow(),
      revokedBy: p.uid,
      updatedAt: serverNow(),
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'membership.revoked',
      targetType: 'membership',
      targetId: id,
      scope,
      details: { userId: m.userId, roles: m.roles },
    });
    if (m.classId && m.roles.includes('STUDENT')) {
      await this.leaveTeam(m.classId, m.userId);
      await this.tenancy.refreshStudentCount(m.classId);
    }
    return withId(id, (await ref.get()).data());
  }

  /** A student removed from a class loses their company membership in that class too (T18). */
  private async leaveTeam(classId: string, uid: string) {
    const db = this.firebase.firestore;
    const lockRef = db.collection('classTeamMembers').doc(`${classId}-${uid}`);
    await db.runTransaction(async (tx) => {
      const lock = await tx.get(lockRef);
      if (!lock.exists) return;
      const companyId = lock.get('companyId') as string;
      const memRef = this.col.doc(membershipId('COMPANY', companyId, uid));
      const mem = await tx.get(memRef);
      tx.delete(lockRef);
      if (mem.exists)
        tx.update(memRef, { status: 'REVOKED', revokedAt: serverNow(), updatedAt: serverNow() });
      tx.update(db.collection('teams').doc(lock.get('teamId') as string), {
        memberCount: FieldValue.increment(-1),
      });
      tx.update(db.collection('companies').doc(companyId), {
        memberCount: FieldValue.increment(-1),
      });
    });
  }

  async listClassMembers(p: AuthenticatedPrincipal, classId: string) {
    const cls = await this.tenancy.getClass(classId);
    const scope = this.tenancy.classScope(cls);
    this.authz.assert(p, 'students.read', scope);

    const [mSnap, eSnap] = await Promise.all([
      this.col
        .where('classId', '==', classId)
        .where('scopeType', '==', 'CLASS')
        .where('status', '==', 'ACTIVE')
        .limit(2000)
        .get(),
      this.firebase.firestore
        .collection('enrollments')
        .where('classId', '==', classId)
        .limit(2000)
        .get(),
    ]);
    const enrollments = new Map(eSnap.docs.map((d) => [d.get('userId') as string, d.data()]));
    const memberships = mSnap.docs.map((d) => ({ id: d.id, ...(d.data() as MembershipDoc) }));
    const userDocs = new Map<string, FirebaseFirestore.DocumentData>();
    for (const part of chunk(
      memberships.map((m) => m.userId),
      100,
    )) {
      const snaps = await this.firebase.firestore.getAll(
        ...part.map((u) => this.firebase.firestore.collection('users').doc(u)),
      );
      for (const s of snaps) if (s.exists) userDocs.set(s.id, s.data()!);
    }
    return memberships
      .map((m) => {
        const u = userDocs.get(m.userId);
        const e = enrollments.get(m.userId);
        return {
          membershipId: m.id,
          userId: m.userId,
          roles: m.roles,
          email: u?.email ?? null,
          fullName: u?.fullName ?? null,
          accountStatus: u?.status ?? null,
          studentId: (u?.studentIds as Record<string, string> | undefined)?.[cls.tenantId] ?? null,
          group: e?.group ?? null,
          company: e?.company ?? null,
          companyRole: e?.role ?? null,
        };
      })
      .sort((a, b) => (a.studentId ?? a.email ?? '').localeCompare(b.studentId ?? b.email ?? ''));
  }

  /** Memberships of the current user with human-readable scope names (T03). */
  async describeForUser(p: AuthenticatedPrincipal) {
    const db = this.firebase.firestore;
    const ids = (field: 'tenantId' | 'classId' | 'facultyId' | 'companyId') => [
      ...new Set(p.memberships.map((m) => m[field]).filter((v): v is string => Boolean(v))),
    ];
    const load = async (col: string, list: string[]) => {
      const map = new Map<string, FirebaseFirestore.DocumentData>();
      for (const part of chunk(list, 100)) {
        const snaps = await db.getAll(...part.map((id) => db.collection(col).doc(id)));
        for (const s of snaps) if (s.exists) map.set(s.id, s.data()!);
      }
      return map;
    };
    const [unis, classes, faculties, companies] = await Promise.all([
      load('universities', ids('tenantId')),
      load('classes', ids('classId')),
      load('faculties', ids('facultyId')),
      load('companies', ids('companyId')),
    ]);
    return {
      platformRoles: p.platformRoles ?? [],
      memberships: p.memberships.map((m) => ({
        id: m.id,
        scopeType: m.scopeType,
        roles: m.roles,
        mode: m.mode,
        tenantId: m.tenantId ?? null,
        universityName: m.tenantId ? (unis.get(m.tenantId)?.name ?? null) : null,
        facultyId: m.facultyId ?? null,
        facultyName: m.facultyId ? (faculties.get(m.facultyId)?.name ?? null) : null,
        classId: m.classId ?? null,
        classCode: m.classId ? (classes.get(m.classId)?.code ?? null) : null,
        className: m.classId ? (classes.get(m.classId)?.name ?? null) : null,
        companyId: m.companyId ?? null,
        companyName: m.companyId ? (companies.get(m.companyId)?.name ?? null) : null,
        companyStatus: m.companyId ? (companies.get(m.companyId)?.status ?? null) : null,
      })),
    };
  }
}
