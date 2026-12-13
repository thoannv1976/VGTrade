import { Injectable } from '@nestjs/common';
import { can, type Permission } from '@vgtrade/permissions';
import type { CompanyPosition } from '@vgtrade/types';
import { PLAN_FIELDS, type CompanyProfileInput } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import { membershipId } from '../memberships/memberships.service.js';
import { CompanyAccess, type CompanyDoc } from './company-access.js';
import { TeamsService } from './teams.service.js';

/** Profile fields students may edit (never status, mode, verification or scope ids). */
const PROFILE_FIELDS = [
  'name',
  'nameVi',
  'slogan',
  'industry',
  'mainProducts',
  'introduction',
  'vision',
  'mission',
  'coreValues',
  'address',
  'website',
  'contactEmail',
  'contactPhone',
  'productionCapacity',
  'targetMarkets',
  'certifications',
  'tradePolicies',
] as const;

const MIN_PLAN_TEXT = 20;

@Injectable()
export class CompaniesService {
  constructor(
    private readonly access: CompanyAccess,
    private readonly teams: TeamsService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.access.db;
  }

  private async load(p: AuthenticatedPrincipal, id: string, permission: Permission) {
    const company = await this.access.company(id);
    const scope = this.access.scope(company, id);
    this.authz.assert(p, permission, scope);
    return { company, scope };
  }

  // ------------------------------------------------------------------ read
  async detail(p: AuthenticatedPrincipal, id: string) {
    const { company, scope } = await this.load(p, id, 'company.read');
    const [members, planSnap, storeSnap, team] = await Promise.all([
      this.teams.members(id, company.tenantId),
      this.db.collection('companyPlans').doc(id).get(),
      this.db.collection('stores').doc(id).get(),
      this.access.team(company.teamId),
    ]);
    const plan = planSnap.data() ?? {};
    const store = storeSnap.data() ?? {};
    const mine = p.memberships.find((m) => m.scopeType === 'COMPANY' && m.companyId === id);
    const myPermissions = (
      [
        'company.update',
        'company.members.manage',
        'strategy.manage',
        'store.design',
        'companies.approve',
        'teams.manage',
        'class.manage',
        'finance.read',
        'products.create',
        'inventory.manage',
        'ai.use',
        'analytics.read',
        'marketing.manage',
        'customers.manage',
        'quotations.manage',
        'simulation.manage',
      ] as Permission[]
    ).filter((perm) => can(p, perm, scope));
    return {
      company,
      team: {
        id: team.id,
        name: team.name,
        joinCode: team.joinCode,
        memberCount: team.memberCount,
      },
      members,
      plan: { status: plan.status ?? 'DRAFT', reviewComment: plan.reviewComment ?? null },
      store: { status: store.status ?? 'DRAFT', slug: store.slug ?? company.slug },
      steps: this.steps(company, members, plan, store),
      me: {
        positions: (mine?.roles ?? []).filter((r) => r.startsWith('COMPANY_')),
        permissions: myPermissions,
      },
    };
  }

  /** The 8-step founding workflow (spec 11) as a checklist. */
  steps(
    c: CompanyDoc,
    members: { positions: string[] }[],
    plan: FirebaseFirestore.DocumentData,
    store: FirebaseFirestore.DocumentData,
  ) {
    const profileDone = Boolean(
      c.name && c.industry && (c.mainProducts as string | undefined)?.trim(),
    );
    const rolesDone =
      members.length > 0 &&
      members.some((m) => m.positions.includes('COMPANY_CEO')) &&
      members.every((m) => m.positions.length > 0);
    return [
      { key: 'team', done: members.length > 0 },
      { key: 'profile', done: profileDone },
      { key: 'roles', done: rolesDone },
      { key: 'markets', done: (c.targetMarkets ?? []).length > 0 },
      { key: 'plan', done: this.planComplete(plan) },
      { key: 'store', done: Boolean(store.updatedAt) },
      { key: 'approved', done: plan.status === 'APPROVED' },
      { key: 'published', done: store.status === 'PUBLISHED' },
    ];
  }

  private planComplete(plan: FirebaseFirestore.DocumentData): boolean {
    return PLAN_FIELDS.every((f) => String(plan[f] ?? '').trim().length >= MIN_PLAN_TEXT);
  }

  // ------------------------------------------------------------------ profile
  async updateProfile(p: AuthenticatedPrincipal, id: string, input: CompanyProfileInput) {
    const { company, scope } = await this.load(p, id, 'company.update');
    await this.access.writableClass(company.classId);
    const patch: Record<string, unknown> = {};
    for (const f of PROFILE_FIELDS) if (input[f] !== undefined) patch[f] = input[f];
    if (patch.targetMarkets) patch.targetMarkets = [...new Set(patch.targetMarkets as string[])];
    await this.db
      .collection('companies')
      .doc(id)
      .update({ ...patch, updatedAt: serverNow(), updatedBy: p.uid });
    await this.audit.log({
      actorUid: p.uid,
      action: 'company.profile_updated',
      targetType: 'company',
      targetId: id,
      scope,
      details: { fields: Object.keys(patch) },
    });
    return this.access.company(id);
  }

  // ------------------------------------------------------------------ members
  async assignPositions(
    p: AuthenticatedPrincipal,
    id: string,
    uid: string,
    positions: CompanyPosition[],
  ) {
    const { company, scope } = await this.load(p, id, 'company.members.manage');
    await this.access.writableClass(company.classId);
    const ref = this.db.collection('memberships').doc(membershipId('COMPANY', id, uid));
    const unique = [...new Set(positions)];
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('status') !== 'ACTIVE') throw NotFound('Company member');
      const had = (snap.get('roles') as string[]).includes('COMPANY_CEO');
      if (had && !unique.includes('COMPANY_CEO')) {
        const ceos = await tx.get(
          this.db
            .collection('memberships')
            .where('companyId', '==', id)
            .where('scopeType', '==', 'COMPANY')
            .where('status', '==', 'ACTIVE')
            .where('roles', 'array-contains', 'COMPANY_CEO'),
        );
        if (ceos.size <= 1)
          throw Conflict('The company must keep at least one CEO – assign another CEO first');
      }
      tx.update(ref, { roles: ['STUDENT', ...unique], updatedAt: serverNow(), updatedBy: p.uid });
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'company.positions_assigned',
      targetType: 'membership',
      targetId: ref.id,
      scope,
      details: { userId: uid, positions: unique },
    });
    return this.teams.members(id, company.tenantId);
  }

  /** Fine-grained adjustment of one member's permissions – lecturer only. */
  async setMemberPermissions(
    p: AuthenticatedPrincipal,
    id: string,
    uid: string,
    input: { grantedPermissions: Permission[]; revokedPermissions: Permission[] },
  ) {
    const { company, scope } = await this.load(p, id, 'company.read');
    this.authz.assert(p, 'class.manage', scope);
    await this.access.writableClass(company.classId);
    const overlap = input.grantedPermissions.filter((x) => input.revokedPermissions.includes(x));
    if (overlap.length)
      throw Invalid(`A permission cannot be both granted and revoked: ${overlap.join(', ')}`);
    const ref = this.db.collection('memberships').doc(membershipId('COMPANY', id, uid));
    const snap = await ref.get();
    if (!snap.exists || snap.get('status') !== 'ACTIVE') throw NotFound('Company member');
    await ref.update({ ...input, updatedAt: serverNow(), updatedBy: p.uid });
    await this.audit.log({
      actorUid: p.uid,
      action: 'company.permissions_adjusted',
      targetType: 'membership',
      targetId: ref.id,
      scope,
      details: { userId: uid, ...input },
    });
    return this.teams.members(id, company.tenantId);
  }

  // ------------------------------------------------------------------ business plan
  async getPlan(p: AuthenticatedPrincipal, id: string) {
    await this.load(p, id, 'company.read');
    const snap = await this.db.collection('companyPlans').doc(id).get();
    return withId(snap.id, snap.data());
  }

  async updatePlan(
    p: AuthenticatedPrincipal,
    id: string,
    input: Record<string, string | undefined>,
  ) {
    const { company, scope } = await this.load(p, id, 'strategy.manage');
    await this.access.writableClass(company.classId);
    const ref = this.db.collection('companyPlans').doc(id);
    const status = (await ref.get()).get('status') as string;
    if (status === 'SUBMITTED' || status === 'APPROVED')
      throw Conflict(`Plan is ${status}; it can no longer be edited`);
    const patch = Object.fromEntries(
      PLAN_FIELDS.filter((f) => input[f] !== undefined).map((f) => [f, input[f]]),
    );
    await ref.update({ ...patch, updatedAt: serverNow(), updatedBy: p.uid });
    await this.audit.log({
      actorUid: p.uid,
      action: 'company.plan_updated',
      targetType: 'company',
      targetId: id,
      scope,
      details: { fields: Object.keys(patch) },
    });
    return this.getPlan(p, id);
  }

  async submitPlan(p: AuthenticatedPrincipal, id: string) {
    const { company, scope } = await this.load(p, id, 'company.update');
    await this.access.writableClass(company.classId);
    const detail = await this.detail(p, id);
    const missing = detail.steps
      .filter((s) => ['team', 'profile', 'roles', 'markets', 'plan'].includes(s.key) && !s.done)
      .map((s) => s.key);
    if (missing.length)
      throw Invalid('Complete these founding steps before submitting', { missing });
    const ref = this.db.collection('companyPlans').doc(id);
    await this.db.runTransaction(async (tx) => {
      const plan = await tx.get(ref);
      const status = plan.get('status') as string;
      if (status !== 'DRAFT' && status !== 'REJECTED') throw Conflict(`Plan is already ${status}`);
      tx.update(ref, {
        status: 'SUBMITTED',
        submittedAt: serverNow(),
        submittedBy: p.uid,
        reviewComment: null,
      });
      tx.update(this.db.collection('companies').doc(id), {
        status: 'PLAN_SUBMITTED',
        updatedAt: serverNow(),
      });
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'company.plan_submitted',
      targetType: 'company',
      targetId: id,
      scope,
    });
    return this.detail(p, id);
  }

  /** Lecturer decision (step 7). Approval activates the company (step 8 = publish store). */
  async reviewPlan(
    p: AuthenticatedPrincipal,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    comment?: string,
  ) {
    const { company, scope } = await this.load(p, id, 'company.read');
    this.authz.assert(p, 'companies.approve', scope);
    if (p.memberships.some((m) => m.scopeType === 'COMPANY' && m.companyId === id)) {
      throw Forbidden('Company members cannot review their own plan');
    }
    await this.access.writableClass(company.classId);
    const ref = this.db.collection('companyPlans').doc(id);
    await this.db.runTransaction(async (tx) => {
      const plan = await tx.get(ref);
      if (plan.get('status') !== 'SUBMITTED')
        throw Conflict('Only a submitted plan can be reviewed');
      tx.update(ref, {
        status: decision,
        reviewComment: comment ?? null,
        reviewedBy: p.uid,
        reviewedAt: serverNow(),
      });
      tx.update(this.db.collection('companies').doc(id), {
        status: decision === 'APPROVED' ? 'ACTIVE' : 'DRAFT',
        ...(decision === 'APPROVED' ? { activatedAt: serverNow() } : {}),
        updatedAt: serverNow(),
      });
    });
    await this.audit.log({
      actorUid: p.uid,
      action: decision === 'APPROVED' ? 'company.plan_approved' : 'company.plan_rejected',
      targetType: 'company',
      targetId: id,
      scope,
      details: { comment: comment ?? null },
    });
    return this.detail(p, id);
  }
}
