import { Injectable } from '@nestjs/common';
import type { ResourceScope } from '@vgtrade/types';
import { Conflict, NotFound } from '../../common/errors.js';
import { withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { TenancyService, type ClassDoc } from '../tenancy/tenancy.service.js';

export interface CompanyDoc {
  tenantId: string;
  classId: string;
  teamId: string;
  name: string;
  slug: string;
  mode: 'TRAINING' | 'LIVE';
  verificationStatus: 'SIMULATED' | 'VERIFIED';
  status: 'DRAFT' | 'PLAN_SUBMITTED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  industry: string | null;
  targetMarkets: string[];
  memberCount: number;
  [key: string]: unknown;
}

export interface TeamDoc {
  tenantId: string;
  classId: string;
  companyId: string;
  name: string;
  joinCode: string;
  memberCount: number;
  status: 'ACTIVE' | 'ARCHIVED';
}

/** Loads companies/teams and derives their scope from STORED data (never from the request). */
@Injectable()
export class CompanyAccess {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly tenancy: TenancyService,
  ) {}

  get db() {
    return this.firebase.firestore;
  }

  async company(id: string): Promise<CompanyDoc & { id: string }> {
    const snap = await this.db.collection('companies').doc(id).get();
    if (!snap.exists) throw NotFound('Company');
    return withId(snap.id, snap.data() as CompanyDoc);
  }

  async team(id: string): Promise<TeamDoc & { id: string }> {
    const snap = await this.db.collection('teams').doc(id).get();
    if (!snap.exists) throw NotFound('Team');
    return withId(snap.id, snap.data() as TeamDoc);
  }

  scope(
    c: { tenantId: string; classId: string; mode?: 'TRAINING' | 'LIVE' },
    companyId: string,
  ): ResourceScope {
    return { tenantId: c.tenantId, classId: c.classId, companyId, mode: c.mode ?? 'TRAINING' };
  }

  /** Companies of a LOCKED/ARCHIVED class are read-only (end of semester). */
  async writableClass(classId: string): Promise<ClassDoc & { id: string }> {
    const cls = await this.tenancy.getClass(classId);
    if (cls.status !== 'ACTIVE') throw Conflict(`Class is ${cls.status}; changes are disabled`);
    return cls;
  }
}
