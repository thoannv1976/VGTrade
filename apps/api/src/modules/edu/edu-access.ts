import { Injectable } from '@nestjs/common';
import { can, type Permission } from '@vgtrade/permissions';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Forbidden } from '../../common/errors.js';
import { chunk } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { type ClassDoc, TenancyService } from '../tenancy/tenancy.service.js';

export interface RosterEntry {
  uid: string;
  studentId: string | null;
  fullName: string;
  email: string | null;
  companyId: string | null;
  companyName: string | null;
}

/** Class-scoped access helpers for the Education Center (scope always comes from the class record). */
@Injectable()
export class EduAccess {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly tenancy: TenancyService,
    private readonly authz: AuthorizationService,
  ) {}

  get db() {
    return this.firebase.firestore;
  }

  async cls(classId: string) {
    const c = await this.tenancy.getClass(classId);
    return { cls: c, scope: this.tenancy.classScope(c) };
  }

  async assert(p: AuthenticatedPrincipal, permission: Permission, classId: string) {
    const r = await this.cls(classId);
    this.authz.assert(p, permission, r.scope);
    return r;
  }

  can(
    p: AuthenticatedPrincipal,
    permission: Permission,
    scope: { tenantId: string; classId: string },
  ) {
    return can(p, permission, { ...scope, mode: 'TRAINING' });
  }

  writable(c: ClassDoc) {
    if (c.status !== 'ACTIVE') throw Conflict(`Class is ${c.status}; changes are disabled`);
  }

  /** The student's company in this class (from their own active COMPANY membership). */
  studentCompanyId(p: AuthenticatedPrincipal, classId: string): string | null {
    const m = p.memberships.find(
      (x) =>
        x.scopeType === 'COMPANY' && x.classId === classId && x.companyId && x.status === 'ACTIVE',
    );
    return m?.companyId ?? null;
  }

  isStudentOf(p: AuthenticatedPrincipal, classId: string) {
    return p.memberships.some(
      (m) =>
        m.scopeType === 'CLASS' &&
        m.classId === classId &&
        m.status === 'ACTIVE' &&
        m.roles.includes('STUDENT'),
    );
  }

  assertStudent(p: AuthenticatedPrincipal, classId: string) {
    if (!this.isStudentOf(p, classId)) throw Forbidden('Only students of this class can submit');
  }

  async companies(classId: string) {
    const snap = await this.db.collection('companies').where('classId', '==', classId).get();
    return snap.docs.map((d) => ({
      id: d.id,
      name: d.get('name') as string,
      status: d.get('status') as string,
      teamId: d.get('teamId') as string,
      data: d.data(),
    }));
  }

  /** Students enrolled in the class with their company (if any). */
  async roster(classId: string): Promise<RosterEntry[]> {
    const [enr, mems, companies] = await Promise.all([
      this.db.collection('enrollments').where('classId', '==', classId).get(),
      this.db
        .collection('memberships')
        .where('classId', '==', classId)
        .where('scopeType', '==', 'COMPANY')
        .where('status', '==', 'ACTIVE')
        .get(),
      this.companies(classId),
    ]);
    const companyOf = new Map(
      mems.docs.map((m) => [m.get('userId') as string, m.get('companyId') as string]),
    );
    const names = new Map(companies.map((c) => [c.id, c.name]));
    const uids = enr.docs.map((e) => e.get('userId') as string);
    const users = new Map<string, FirebaseFirestore.DocumentData>();
    for (const part of chunk(uids, 100)) {
      const snaps = await this.db.getAll(...part.map((u) => this.db.collection('users').doc(u)));
      snaps.forEach((s) => s.exists && users.set(s.id, s.data()!));
    }
    return enr.docs
      .map((e) => {
        const uid = e.get('userId') as string;
        const u = users.get(uid);
        const companyId = companyOf.get(uid) ?? null;
        return {
          uid,
          studentId: (e.get('studentId') as string | undefined) ?? null,
          fullName: (u?.fullName as string | undefined) ?? '',
          email: (u?.email as string | undefined) ?? null,
          companyId,
          companyName: companyId ? (names.get(companyId) ?? null) : null,
        };
      })
      .sort((a, b) => (a.studentId ?? a.fullName).localeCompare(b.studentId ?? b.fullName));
  }

  async companyMemberUids(companyId: string) {
    const snap = await this.db
      .collection('memberships')
      .where('companyId', '==', companyId)
      .where('scopeType', '==', 'COMPANY')
      .where('status', '==', 'ACTIVE')
      .get();
    return snap.docs.map((d) => d.get('userId') as string);
  }
}
