import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import { slugify } from '@vgtrade/shared-utils';
import type { CompanyPosition, Role } from '@vgtrade/types';
import { PLAN_FIELDS } from '@vgtrade/validation';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { chunk, newId, serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import { membershipId } from '../memberships/memberships.service.js';
import { TenancyService, type ClassDoc } from '../tenancy/tenancy.service.js';
import { CompanyAccess, type TeamDoc } from './company-access.js';

type Cls = ClassDoc & {
  id: string;
  settings: ClassDoc['settings'] & { teamFormation?: 'LECTURER' | 'SELF' };
};

const JOIN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

export const DEFAULT_SECTIONS = [
  { type: 'hero', enabled: true },
  { type: 'about', enabled: true },
  { type: 'featuredProducts', enabled: true },
  { type: 'capabilities', enabled: true },
  { type: 'certifications', enabled: true },
  { type: 'exportInfo', enabled: true },
  { type: 'video', enabled: false },
  { type: 'contact', enabled: true },
  { type: 'rfqCta', enabled: true },
];

function joinCode(): string {
  return Array.from({ length: 6 }, () => JOIN_ALPHABET[randomInt(JOIN_ALPHABET.length)]).join('');
}

function positionsOf(roles: readonly string[]): CompanyPosition[] {
  return roles.filter((r): r is CompanyPosition => r.startsWith('COMPANY_'));
}

/**
 * Teams (spec 11): every team owns exactly one training company and one main store.
 * A student belongs to at most one team per class (lock document classTeamMembers/{classId}-{uid}).
 */
@Injectable()
export class TeamsService {
  constructor(
    private readonly access: CompanyAccess,
    private readonly tenancy: TenancyService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.access.db;
  }

  private classScope(cls: Cls) {
    return this.tenancy.classScope(cls);
  }

  async updateSettings(
    p: AuthenticatedPrincipal,
    classId: string,
    input: { teamFormation?: 'LECTURER' | 'SELF'; teamSizeMin?: number; teamSizeMax?: number },
  ) {
    const cls = (await this.access.writableClass(classId)) as Cls;
    this.authz.assert(p, 'class.manage', this.classScope(cls));
    const next = {
      ...cls.settings,
      ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)),
    };
    if (next.teamSizeMax < next.teamSizeMin) throw Invalid('teamSizeMax must be ≥ teamSizeMin');
    await this.db
      .collection('classes')
      .doc(classId)
      .update({ settings: next, updatedAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'class.settings_changed',
      targetType: 'class',
      targetId: classId,
      scope: this.classScope(cls),
      details: input,
    });
    return this.tenancy.getClass(classId);
  }

  // ------------------------------------------------------------------ create
  /** Creates team + company + business plan + store in one batch. */
  async createTeamWithCompany(actorUid: string, cls: Cls, name: string, companyName?: string) {
    const teamId = newId('team');
    const companyId = newId('co');
    const coName = (companyName ?? `${name} Company`).trim();
    const slug = await this.reserveSlug(slugify(coName) || 'company', companyId);
    const scope = { tenantId: cls.tenantId, classId: cls.id, mode: cls.mode };
    const batch = this.db.batch();
    batch.set(this.db.collection('teams').doc(teamId), {
      ...scope,
      companyId,
      name,
      joinCode: joinCode(),
      memberCount: 0,
      status: 'ACTIVE',
      createdBy: actorUid,
      createdAt: serverNow(),
    } satisfies Omit<TeamDoc, never> & Record<string, unknown>);
    batch.set(this.db.collection('companies').doc(companyId), {
      ...scope,
      teamId,
      name: coName,
      slug,
      verificationStatus: 'SIMULATED',
      status: 'DRAFT',
      industry: null,
      targetMarkets: [],
      certifications: [],
      baseCurrency: 'USD',
      memberCount: 0,
      simulated: true,
      createdBy: actorUid,
      createdAt: serverNow(),
    });
    batch.set(this.db.collection('companyPlans').doc(companyId), {
      ...scope,
      companyId,
      status: 'DRAFT',
      ...Object.fromEntries(PLAN_FIELDS.map((f) => [f, ''])),
      createdAt: serverNow(),
    });
    batch.set(this.db.collection('stores').doc(companyId), {
      ...scope,
      companyId,
      slug,
      status: 'DRAFT',
      template: 'classic',
      theme: { primaryColor: '#0b2545', accentColor: '#c8102e' },
      tagline: { en: '', vi: '' },
      sections: DEFAULT_SECTIONS,
      logoUrl: null,
      bannerUrl: null,
      createdAt: serverNow(),
    });
    await batch.commit();
    await this.audit.log({
      actorUid,
      action: 'team.created',
      targetType: 'team',
      targetId: teamId,
      scope: { ...scope, companyId },
      details: { name, companyName: coName },
    });
    return { teamId, companyId, slug };
  }

  /** Store slugs are globally unique; collisions get a numeric suffix. */
  async reserveSlug(base: string, storeId: string): Promise<string> {
    const root = base.slice(0, 70) || 'company';
    for (let i = 1; i < 200; i++) {
      const slug = i === 1 ? root : `${root}-${i}`;
      try {
        await this.db
          .collection('storeSlugs')
          .doc(slug)
          .create({ storeId, createdAt: serverNow() });
        return slug;
      } catch {
        // taken – try the next suffix
      }
    }
    throw Conflict('Could not allocate a store address');
  }

  /** Lecturer creates a team; in SELF mode a student creates one and becomes CEO. */
  async create(
    p: AuthenticatedPrincipal,
    classId: string,
    input: { name: string; companyName?: string },
  ) {
    const cls = (await this.access.writableClass(classId)) as Cls;
    const scope = this.classScope(cls);
    if (can(p, 'teams.manage', scope)) {
      return this.createTeamWithCompany(p.uid, cls, input.name, input.companyName);
    }
    this.assertSelfFormation(p, cls);
    const lock = await this.db.collection('classTeamMembers').doc(`${cls.id}-${p.uid}`).get();
    if (lock.exists) throw Conflict('You are already in a team of this class');
    const created = await this.createTeamWithCompany(p.uid, cls, input.name, input.companyName);
    await this.addMemberTx(cls, created.teamId, p.uid, ['COMPANY_CEO']);
    return created;
  }

  private assertSelfFormation(p: AuthenticatedPrincipal, cls: Cls) {
    if (!can(p, 'assignments.submit', this.classScope(cls))) throw Forbidden();
    if (cls.settings.teamFormation !== 'SELF')
      throw Forbidden('Teams in this class are formed by the lecturer');
  }

  async join(p: AuthenticatedPrincipal, classId: string, code: string) {
    const cls = (await this.access.writableClass(classId)) as Cls;
    this.assertSelfFormation(p, cls);
    const snap = await this.db
      .collection('teams')
      .where('classId', '==', classId)
      .where('joinCode', '==', code)
      .limit(1)
      .get();
    const team = snap.docs[0];
    if (!team) throw NotFound('Team with this code');
    await this.addMemberTx(cls, team.id, p.uid, []);
    await this.audit.log({
      actorUid: p.uid,
      action: 'team.joined',
      targetType: 'team',
      targetId: team.id,
      scope: this.classScope(cls),
    });
    return withId(team.id, team.data());
  }

  // ------------------------------------------------------------------ membership
  /**
   * Adds a class student to a team: lock + company membership + counters, atomically.
   * Throws CONFLICT if the student is already in another team or the team is full.
   */
  async addMemberTx(cls: Cls, teamId: string, uid: string, positions: CompanyPosition[]) {
    const teamRef = this.db.collection('teams').doc(teamId);
    const lockRef = this.db.collection('classTeamMembers').doc(`${cls.id}-${uid}`);
    const classMemberRef = this.db
      .collection('memberships')
      .doc(membershipId('CLASS', cls.id, uid));
    await this.db.runTransaction(async (tx) => {
      const [teamSnap, lockSnap, cmSnap] = await Promise.all([
        tx.get(teamRef),
        tx.get(lockRef),
        tx.get(classMemberRef),
      ]);
      if (!teamSnap.exists || teamSnap.get('classId') !== cls.id) throw NotFound('Team');
      const team = teamSnap.data() as TeamDoc;
      if (
        !cmSnap.exists ||
        cmSnap.get('status') !== 'ACTIVE' ||
        !(cmSnap.get('roles') as string[]).includes('STUDENT')
      ) {
        throw Invalid('Only students enrolled in this class can join a team');
      }
      if (lockSnap.exists) {
        if (lockSnap.get('teamId') === teamId) return; // idempotent
        throw Conflict('Student is already in another team of this class');
      }
      if (team.memberCount >= cls.settings.teamSizeMax)
        throw Conflict(`Team is full (max ${cls.settings.teamSizeMax})`);
      const companyRef = this.db.collection('companies').doc(team.companyId);
      const roles: Role[] = ['STUDENT', ...new Set(positions)];
      tx.set(lockRef, {
        classId: cls.id,
        userId: uid,
        teamId,
        companyId: team.companyId,
        createdAt: serverNow(),
      });
      tx.set(this.db.collection('memberships').doc(membershipId('COMPANY', team.companyId, uid)), {
        userId: uid,
        scopeType: 'COMPANY',
        scopeId: team.companyId,
        tenantId: cls.tenantId,
        facultyId: cls.facultyId ?? null,
        classId: cls.id,
        companyId: team.companyId,
        teamId,
        roles,
        grantedPermissions: [],
        revokedPermissions: [],
        mode: cls.mode,
        status: 'ACTIVE',
        updatedAt: serverNow(),
        createdAt: serverNow(),
      });
      tx.update(teamRef, { memberCount: FieldValue.increment(1) });
      tx.update(companyRef, { memberCount: FieldValue.increment(1) });
    });
  }

  async addMember(
    p: AuthenticatedPrincipal,
    teamId: string,
    uid: string,
    positions: CompanyPosition[],
  ) {
    const team = await this.access.team(teamId);
    const cls = (await this.access.writableClass(team.classId)) as Cls;
    this.authz.assert(p, 'teams.manage', this.classScope(cls));
    await this.addMemberTx(cls, teamId, uid, positions);
    await this.audit.log({
      actorUid: p.uid,
      action: 'team.member_added',
      targetType: 'team',
      targetId: teamId,
      scope: this.access.scope(team, team.companyId),
      details: { userId: uid, positions },
    });
    return this.detail(p, teamId);
  }

  async removeMember(p: AuthenticatedPrincipal, teamId: string, uid: string) {
    const team = await this.access.team(teamId);
    await this.access.writableClass(team.classId);
    const scope = this.access.scope(team, team.companyId);
    if (!can(p, 'teams.manage', scope) && !can(p, 'company.members.manage', scope))
      throw Forbidden();
    await this.removeMemberTx(team.classId, teamId, team.companyId, uid);
    await this.audit.log({
      actorUid: p.uid,
      action: 'team.member_removed',
      targetType: 'team',
      targetId: teamId,
      scope,
      details: { userId: uid },
    });
    return this.detail(p, teamId);
  }

  async removeMemberTx(classId: string, teamId: string, companyId: string, uid: string) {
    const lockRef = this.db.collection('classTeamMembers').doc(`${classId}-${uid}`);
    const memRef = this.db.collection('memberships').doc(membershipId('COMPANY', companyId, uid));
    await this.db.runTransaction(async (tx) => {
      const [lock, mem] = await Promise.all([tx.get(lockRef), tx.get(memRef)]);
      if (!lock.exists || lock.get('teamId') !== teamId) throw NotFound('Team member');
      tx.delete(lockRef);
      if (mem.exists)
        tx.update(memRef, { status: 'REVOKED', revokedAt: serverNow(), updatedAt: serverNow() });
      tx.update(this.db.collection('teams').doc(teamId), { memberCount: FieldValue.increment(-1) });
      tx.update(this.db.collection('companies').doc(companyId), {
        memberCount: FieldValue.increment(-1),
      });
    });
  }

  // ------------------------------------------------------------------ bulk formation
  /** T02: build teams from the Group / Company / Role columns of the student import. */
  async fromImport(p: AuthenticatedPrincipal, classId: string) {
    const cls = (await this.access.writableClass(classId)) as Cls;
    this.authz.assert(p, 'teams.manage', this.classScope(cls));
    const [enrollSnap, lockSnap, teamSnap] = await Promise.all([
      this.db.collection('enrollments').where('classId', '==', classId).limit(3000).get(),
      this.db.collection('classTeamMembers').where('classId', '==', classId).limit(3000).get(),
      this.db.collection('teams').where('classId', '==', classId).limit(1000).get(),
    ]);
    const inTeam = new Set(lockSnap.docs.map((d) => d.get('userId') as string));
    const teamsByName = new Map(
      teamSnap.docs.map((d) => [String(d.get('name')).toLowerCase(), d.id]),
    );
    const groups = new Map<
      string,
      { company?: string; members: { uid: string; role?: CompanyPosition }[] }
    >();
    for (const d of enrollSnap.docs) {
      const e = d.data();
      const group = (e.group as string | null)?.trim() || (e.company as string | null)?.trim();
      if (!group || inTeam.has(e.userId as string)) continue;
      const g = groups.get(group) ?? {
        company: (e.company as string | null) ?? undefined,
        members: [],
      };
      g.members.push({
        uid: e.userId as string,
        role: (e.role as CompanyPosition | null) ?? undefined,
      });
      groups.set(group, g);
    }

    let teamsCreated = 0;
    let membersAdded = 0;
    const errors: { userId: string; error: string }[] = [];
    for (const [name, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      let teamId = teamsByName.get(name.toLowerCase());
      if (!teamId) {
        teamId = (await this.createTeamWithCompany(p.uid, cls, name, g.company)).teamId;
        teamsByName.set(name.toLowerCase(), teamId);
        teamsCreated++;
      }
      for (const m of g.members) {
        try {
          await this.addMemberTx(cls, teamId, m.uid, m.role ? [m.role] : []);
          membersAdded++;
        } catch (err) {
          errors.push({ userId: m.uid, error: (err as Error).message });
        }
      }
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'teams.formed_from_import',
      targetType: 'class',
      targetId: classId,
      scope: this.classScope(cls),
      details: { teamsCreated, membersAdded, errors: errors.length },
    });
    return { teamsCreated, membersAdded, errors };
  }

  /** Randomly split students who are not yet in a team. */
  async autoSplit(p: AuthenticatedPrincipal, classId: string, teamSize?: number) {
    const cls = (await this.access.writableClass(classId)) as Cls;
    this.authz.assert(p, 'teams.manage', this.classScope(cls));
    const { teamSizeMin, teamSizeMax } = cls.settings;
    const size = Math.min(Math.max(teamSize ?? Math.min(5, teamSizeMax), teamSizeMin), teamSizeMax);
    const [memSnap, lockSnap, teamSnap] = await Promise.all([
      this.db
        .collection('memberships')
        .where('classId', '==', classId)
        .where('scopeType', '==', 'CLASS')
        .where('status', '==', 'ACTIVE')
        .limit(3000)
        .get(),
      this.db.collection('classTeamMembers').where('classId', '==', classId).limit(3000).get(),
      this.db.collection('teams').where('classId', '==', classId).limit(1000).get(),
    ]);
    const inTeam = new Set(lockSnap.docs.map((d) => d.get('userId') as string));
    const free = memSnap.docs
      .filter((d) => (d.get('roles') as string[]).includes('STUDENT'))
      .map((d) => d.get('userId') as string)
      .filter((u) => !inTeam.has(u));
    // Fisher–Yates shuffle
    for (let i = free.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [free[i], free[j]] = [free[j]!, free[i]!];
    }
    const groups = chunk(free, size);
    // fold a too-small last group into the previous ones
    const last = groups[groups.length - 1];
    if (groups.length > 1 && last && last.length < teamSizeMin) {
      groups.pop();
      last.forEach((u, i) => {
        const target = groups[i % groups.length]!;
        if (target.length < teamSizeMax) target.push(u);
        else groups.push([u]);
      });
    }
    let n = teamSnap.size;
    let membersAdded = 0;
    for (const g of groups) {
      n++;
      const { teamId } = await this.createTeamWithCompany(
        p.uid,
        cls,
        `Team ${String(n).padStart(2, '0')}`,
      );
      for (const uid of g) {
        await this.addMemberTx(cls, teamId, uid, []);
        membersAdded++;
      }
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'teams.auto_split',
      targetType: 'class',
      targetId: classId,
      scope: this.classScope(cls),
      details: { teams: groups.length, membersAdded, size },
    });
    return { teamsCreated: groups.length, membersAdded, teamSize: size };
  }

  // ------------------------------------------------------------------ read
  async list(p: AuthenticatedPrincipal, classId: string) {
    const cls = (await this.tenancy.getClass(classId)) as Cls;
    const scope = this.classScope(cls);
    this.authz.assert(p, 'class.read', scope);
    const full = can(p, 'teams.manage', scope) || can(p, 'students.read', scope);
    const teams = await this.db
      .collection('teams')
      .where('classId', '==', classId)
      .limit(1000)
      .get();
    const companyIds = teams.docs.map((d) => d.get('companyId') as string);
    const companies = new Map<string, FirebaseFirestore.DocumentData>();
    const plans = new Map<string, FirebaseFirestore.DocumentData>();
    const stores = new Map<string, FirebaseFirestore.DocumentData>();
    for (const part of chunk(companyIds, 100)) {
      const [c, pl, st] = await Promise.all([
        this.db.getAll(...part.map((id) => this.db.collection('companies').doc(id))),
        full
          ? this.db.getAll(...part.map((id) => this.db.collection('companyPlans').doc(id)))
          : Promise.resolve([]),
        this.db.getAll(...part.map((id) => this.db.collection('stores').doc(id))),
      ]);
      c.forEach((s) => s.exists && companies.set(s.id, s.data()!));
      pl.forEach((s) => s.exists && plans.set(s.id, s.data()!));
      st.forEach((s) => s.exists && stores.set(s.id, s.data()!));
    }
    const myTeamIds = new Set(
      p.memberships
        .filter((m) => m.scopeType === 'COMPANY' && m.classId === classId)
        .map((m) => m.companyId),
    );
    return teams.docs
      .map((d) => {
        const t = d.data() as TeamDoc;
        const c = companies.get(t.companyId);
        const mine = myTeamIds.has(t.companyId);
        return {
          id: d.id,
          name: t.name,
          memberCount: t.memberCount,
          joinCode: full || mine ? t.joinCode : undefined,
          companyId: t.companyId,
          companyName: c?.name ?? null,
          companyStatus: c?.status ?? null,
          industry: c?.industry ?? null,
          planStatus: full ? (plans.get(t.companyId)?.status ?? null) : undefined,
          storeStatus: stores.get(t.companyId)?.status ?? null,
          storeSlug: stores.get(t.companyId)?.slug ?? null,
          mine,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  async detail(p: AuthenticatedPrincipal, teamId: string) {
    const team = await this.access.team(teamId);
    const scope = this.access.scope(team, team.companyId);
    this.authz.assert(p, 'company.read', scope);
    const members = await this.members(team.companyId, team.tenantId);
    return { ...team, members };
  }

  /** Active company members with profile, positions and permission adjustments. */
  async members(companyId: string, tenantId: string) {
    const snap = await this.db
      .collection('memberships')
      .where('companyId', '==', companyId)
      .where('scopeType', '==', 'COMPANY')
      .where('status', '==', 'ACTIVE')
      .limit(50)
      .get();
    const users = snap.docs.length
      ? await this.db.getAll(
          ...snap.docs.map((d) => this.db.collection('users').doc(d.get('userId') as string)),
        )
      : [];
    const byId = new Map(users.filter((u) => u.exists).map((u) => [u.id, u.data()!]));
    return snap.docs
      .map((d) => {
        const m = d.data();
        const u = byId.get(m.userId as string);
        return {
          membershipId: d.id,
          userId: m.userId as string,
          fullName: (u?.fullName as string | undefined) ?? null,
          email: (u?.email as string | undefined) ?? null,
          studentId: (u?.studentIds as Record<string, string> | undefined)?.[tenantId] ?? null,
          accountStatus: (u?.status as string | undefined) ?? null,
          positions: positionsOf(m.roles as string[]),
          grantedPermissions: (m.grantedPermissions as string[]) ?? [],
          revokedPermissions: (m.revokedPermissions as string[]) ?? [],
        };
      })
      .sort((a, b) => (a.studentId ?? '').localeCompare(b.studentId ?? ''));
  }
}
