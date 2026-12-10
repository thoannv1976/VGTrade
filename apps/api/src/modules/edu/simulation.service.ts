import { Injectable } from '@nestjs/common';
import { convertViaBase } from '@vgtrade/shared-utils';
import {
  DEFAULT_LEADERBOARD_WEIGHTS,
  LEADERBOARD_CRITERIA,
  type LeaderboardCriterion,
  SCENARIO_LIBRARY,
} from '@vgtrade/types';
import type { ScenarioInput, SimulationConfigInput } from '@vgtrade/validation';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { chunk, newId, serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../b2b/notifications.service.js';
import { EduAccess } from './edu-access.js';

export interface SimulationConfig extends SimulationConfigInput {
  currency: 'USD';
  currentRound: number;
  updatedAt?: string;
}

export const DEFAULT_SIMULATION: SimulationConfig = {
  currency: 'USD',
  initialCapitalMinor: 1_000_000, // $10,000 (spec 33)
  adBudgetMinor: 150_000, // $1,500 – a limit within the capital
  weeks: 15,
  rounds: 5,
  currentRound: 1,
  markets: ['US', 'EU', 'JP'],
  competitionLevel: 'MEDIUM',
  leaderboardVisible: false,
  publishedCriteria: [...LEADERBOARD_CRITERIA],
  weights: {},
};

interface ScenarioDoc {
  classId: string;
  tenantId: string;
  templateKey: string | null;
  title: { en: string; vi?: string };
  description: string;
  effects: Record<string, number>;
  companyIds: string[];
  status: 'ACTIVE' | 'ENDED';
  startsAt: string;
  endsAt: string | null;
  createdBy: string;
  simulated: true;
}

type Row = {
  companyId: string;
  companyName: string;
  scores: Partial<Record<LeaderboardCriterion, number | null>>;
  metrics: Record<string, number>;
  total: number;
  rank: number;
};

/**
 * Class simulation (EDU08–10, EDU14, EDU16; spec 33–34): virtual capital and ad budget, business
 * scenarios scoped to one class (T16), and a multi-criteria leaderboard (not revenue only).
 * Everything here is simulated and never mixed into real commercial figures.
 */
@Injectable()
export class SimulationService {
  constructor(
    private readonly edu: EduAccess,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.edu.db;
  }

  // ---------------------------------------------------------------- configuration
  async config(classId: string): Promise<SimulationConfig> {
    const snap = await this.db.collection('classSimulations').doc(classId).get();
    return snap.exists
      ? { ...DEFAULT_SIMULATION, ...(snap.data() as SimulationConfig) }
      : { ...DEFAULT_SIMULATION };
  }

  async getConfig(p: AuthenticatedPrincipal, classId: string) {
    const { scope } = await this.edu.assert(p, 'class.read', classId);
    const cfg = await this.config(classId);
    const companies = await this.edu.companies(classId);
    return {
      config: cfg,
      canManage: this.edu.can(p, 'simulation.manage', scope),
      totals: {
        companies: companies.length,
        capitalMinor: cfg.initialCapitalMinor * companies.length,
        adBudgetMinor: cfg.adBudgetMinor * companies.length,
      },
    };
  }

  /** Save the class configuration and allocate capital / ad budget to every company of the class. */
  async saveConfig(p: AuthenticatedPrincipal, classId: string, input: SimulationConfigInput) {
    const { cls, scope } = await this.edu.assert(p, 'simulation.manage', classId);
    this.edu.writable(cls);
    const cur = await this.config(classId);
    const cfg: SimulationConfig = { ...cur, ...input, currency: 'USD' };
    const companies = await this.edu.companies(classId);
    const batch = this.db.batch();
    batch.set(this.db.collection('classSimulations').doc(classId), {
      ...cfg,
      tenantId: cls.tenantId,
      simulated: true,
      updatedBy: p.uid,
      updatedAt: serverNow(),
    });
    for (const c of companies) {
      batch.set(
        this.db.collection('companyFinance').doc(c.id),
        {
          companyId: c.id,
          classId,
          tenantId: cls.tenantId,
          currency: 'USD',
          capitalMinor: cfg.initialCapitalMinor,
          adBudgetMinor: cfg.adBudgetMinor,
          simulated: true,
          updatedAt: serverNow(),
        },
        { merge: true },
      );
    }
    await batch.commit();
    await this.audit.log({
      actorUid: p.uid,
      action: 'simulation.configured',
      targetType: 'class',
      targetId: classId,
      scope,
      details: {
        capital: cfg.initialCapitalMinor,
        adBudget: cfg.adBudgetMinor,
        companies: companies.length,
      },
    });
    return this.getConfig(p, classId);
  }

  // ---------------------------------------------------------------- scenarios (T16)
  library() {
    return SCENARIO_LIBRARY;
  }

  async createScenario(p: AuthenticatedPrincipal, classId: string, input: ScenarioInput) {
    const { cls, scope } = await this.edu.assert(p, 'simulation.manage', classId);
    this.edu.writable(cls);
    const classCompanies = new Set((await this.edu.companies(classId)).map((c) => c.id));
    const foreign = input.companyIds.filter((id) => !classCompanies.has(id));
    if (foreign.length)
      throw Invalid('Scenarios can only target companies of this class', { companyIds: foreign });
    if (input.startsAt && input.endsAt && input.endsAt <= input.startsAt)
      throw Invalid('endsAt must be after startsAt');
    const id = newId('scn');
    const doc: ScenarioDoc = {
      classId,
      tenantId: cls.tenantId,
      templateKey: input.templateKey ?? null,
      title: input.title,
      description: input.description,
      effects: input.effects as Record<string, number>,
      companyIds: input.companyIds,
      status: 'ACTIVE',
      startsAt: input.startsAt ?? new Date().toISOString(),
      endsAt: input.endsAt ?? null,
      createdBy: p.uid,
      simulated: true,
    };
    await this.db
      .collection('scenarios')
      .doc(id)
      .set({ ...doc, createdAt: serverNow() });
    const targets = input.companyIds.length ? input.companyIds : [...classCompanies];
    for (const companyId of targets) {
      await this.notifications.notify({
        companyId,
        type: 'SCENARIO',
        title: `${doc.title.vi || doc.title.en}`,
        link: `/edu/classes/${classId}?tab=scenarios`,
      });
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'scenario.created',
      targetType: 'scenario',
      targetId: id,
      scope,
      details: { templateKey: doc.templateKey, effects: doc.effects, targets: targets.length },
    });
    return withId(id, doc);
  }

  async endScenario(p: AuthenticatedPrincipal, id: string) {
    const snap = await this.db.collection('scenarios').doc(id).get();
    if (!snap.exists) throw NotFound('Scenario');
    const s = snap.data() as ScenarioDoc;
    await this.edu.assert(p, 'simulation.manage', s.classId);
    if (s.status === 'ENDED') throw Conflict('Scenario already ended');
    await snap.ref.update({ status: 'ENDED', endedAt: serverNow() });
    return { ...withId(id, s), status: 'ENDED' };
  }

  private live(s: ScenarioDoc, now = new Date().toISOString()) {
    return s.status === 'ACTIVE' && s.startsAt <= now && (!s.endsAt || s.endsAt > now);
  }

  /** Lecturers see every scenario of the class; students only those that apply to their company. */
  async scenarios(p: AuthenticatedPrincipal, classId: string) {
    const { scope } = await this.edu.assert(p, 'class.read', classId);
    const snap = await this.db
      .collection('scenarios')
      .where('classId', '==', classId)
      .limit(200)
      .get();
    const all = snap.docs
      .map((d) => withId(d.id, d.data() as ScenarioDoc))
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
    if (this.edu.can(p, 'simulation.manage', scope))
      return all.map((s) => ({ ...s, live: this.live(s) }));
    const mine = this.edu.studentCompanyId(p, classId);
    return all
      .filter(
        (s) =>
          this.live(s) && (!s.companyIds.length || (mine !== null && s.companyIds.includes(mine))),
      )
      .map((s) => ({ ...s, live: true }));
  }

  /** Sum of live scenario effects per company (used by checkout for logistics costs). */
  async effectsFor(companyIds: string[]): Promise<Map<string, Record<string, number>>> {
    const out = new Map<string, Record<string, number>>();
    if (!companyIds.length) return out;
    const companies = await this.db.getAll(
      ...companyIds.map((id) => this.db.collection('companies').doc(id)),
    );
    const classOf = new Map(
      companies.filter((c) => c.exists).map((c) => [c.id, c.get('classId') as string]),
    );
    const classIds = [...new Set(classOf.values())];
    const scenarios: ScenarioDoc[] = [];
    for (const part of chunk(classIds, 30)) {
      const snap = await this.db
        .collection('scenarios')
        .where('classId', 'in', part)
        .where('status', '==', 'ACTIVE')
        .get();
      scenarios.push(...snap.docs.map((d) => d.data() as ScenarioDoc));
    }
    for (const id of companyIds) {
      const eff: Record<string, number> = {};
      for (const s of scenarios) {
        if (
          s.classId !== classOf.get(id) ||
          !this.live(s) ||
          (s.companyIds.length && !s.companyIds.includes(id))
        )
          continue;
        for (const [k, v] of Object.entries(s.effects)) eff[k] = (eff[k] ?? 0) + v;
      }
      out.set(id, eff);
    }
    return out;
  }

  // ---------------------------------------------------------------- leaderboard (spec 34)
  async leaderboard(p: AuthenticatedPrincipal, classId: string) {
    const { scope } = await this.edu.assert(p, 'leaderboard.read', classId);
    const cfg = await this.config(classId);
    const isStaff =
      this.edu.can(p, 'simulation.manage', scope) || this.edu.can(p, 'grades.read', scope);
    if (!isStaff && !cfg.leaderboardVisible)
      throw Forbidden('The lecturer has not published the leaderboard yet');
    const rows = await this.compute(classId, cfg);
    const criteria = isStaff ? [...LEADERBOARD_CRITERIA] : cfg.publishedCriteria;
    return {
      round: cfg.currentRound,
      rounds: cfg.rounds,
      visibleToStudents: cfg.leaderboardVisible,
      criteria,
      weights: this.weights(cfg),
      rows: rows.map((r) => ({
        ...r,
        scores: Object.fromEntries(criteria.map((c) => [c, r.scores[c] ?? null])),
        metrics: isStaff ? r.metrics : { revenueUsdMinor: r.metrics.revenueUsdMinor ?? 0 },
      })),
      simulated: true,
    };
  }

  /** Freeze the current standings as a round result and move to the next round. */
  async closeRound(p: AuthenticatedPrincipal, classId: string) {
    const { cls, scope } = await this.edu.assert(p, 'simulation.manage', classId);
    this.edu.writable(cls);
    const cfg = await this.config(classId);
    const rows = await this.compute(classId, cfg);
    await this.db
      .collection('leaderboardSnapshots')
      .doc(`${classId}-r${cfg.currentRound}`)
      .set({
        classId,
        tenantId: cls.tenantId,
        round: cfg.currentRound,
        rows,
        weights: this.weights(cfg),
        simulated: true,
        createdAt: serverNow(),
      });
    await this.db
      .collection('classSimulations')
      .doc(classId)
      .set(
        {
          ...cfg,
          currentRound: Math.min(cfg.currentRound + 1, cfg.rounds),
          tenantId: cls.tenantId,
          updatedAt: serverNow(),
        },
        { merge: true },
      );
    await this.audit.log({
      actorUid: p.uid,
      action: 'simulation.round_closed',
      targetType: 'class',
      targetId: classId,
      scope,
      details: { round: cfg.currentRound },
    });
    return { round: cfg.currentRound, rows };
  }

  async snapshots(p: AuthenticatedPrincipal, classId: string) {
    await this.edu.assert(p, 'leaderboard.read', classId);
    const snap = await this.db
      .collection('leaderboardSnapshots')
      .where('classId', '==', classId)
      .get();
    return snap.docs.map((d) => d.data()).sort((a, b) => (a.round as number) - (b.round as number));
  }

  private weights(cfg: SimulationConfig): Record<LeaderboardCriterion, number> {
    return {
      ...DEFAULT_LEADERBOARD_WEIGHTS,
      ...(cfg.weights as Partial<Record<LeaderboardCriterion, number>>),
    };
  }

  /** Scores 0–100 per criterion. Revenue, profit and capital efficiency are relative to the best company. */
  private async compute(classId: string, cfg: SimulationConfig): Promise<Row[]> {
    const db = this.db;
    const companies = await this.edu.companies(classId);
    const [orders, products, costs, stores, grades, plans] = await Promise.all([
      db.collection('orders').where('classId', '==', classId).limit(5000).get(),
      db.collection('products').where('classId', '==', classId).limit(5000).get(),
      db.collection('productCosts').where('classId', '==', classId).limit(5000).get(),
      db.collection('stores').where('classId', '==', classId).get(),
      db
        .collection('grades')
        .where('classId', '==', classId)
        .where('subjectType', '==', 'TEAM')
        .limit(2000)
        .get(),
      companies.length
        ? db.getAll(...companies.map((c) => db.collection('companyPlans').doc(c.id)))
        : Promise.resolve([]),
    ]);
    const effects = await this.effectsFor(companies.map((c) => c.id));
    const costOf = new Map(costs.docs.map((d) => [d.id, d.data()]));
    const m: Record<string, Record<string, number>> = {};
    const bump = (id: string, k: string, v: number) => {
      m[id] ??= {};
      m[id][k] = (m[id][k] ?? 0) + v;
    };
    for (const d of orders.docs) {
      const o = d.data();
      const id = o.companyId as string;
      if (o.status === 'CANCELLED') {
        if (o.cancelledBy === 'SELLER') bump(id, 'sellerCancellations', 1);
        continue;
      }
      if (!['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(o.paymentStatus as string)) continue;
      const total = (o.totalMinor as number) || 1;
      const keep = 1 - Math.min(1, ((o.refundedMinor as number) ?? 0) / total);
      const st = o.settlement as { subtotalMinor: number; platformFeeMinor: number };
      const revenue = Math.round(st.subtotalMinor * keep);
      const rates = (o.fx as { rates: Record<string, number> }).rates;
      let cogs = 0;
      for (const it of o.items as {
        productId: string | null;
        quantity: number;
        quoteCurrency: string;
        lineTotalMinor: number;
      }[]) {
        const c = it.productId ? costOf.get(it.productId) : undefined;
        const line = c
          ? convertViaBase(
              (c.costPriceMinor as number) * it.quantity,
              c.currency as string,
              'USD',
              rates,
            )
          : null;
        // no cost price recorded → estimate 60% of the line value (marked as an estimate in metrics)
        cogs +=
          line ??
          Math.round(
            (convertViaBase(it.lineTotalMinor, it.quoteCurrency, 'USD', rates) ?? 0) * 0.6,
          );
        if (!c) bump(id, 'estimatedCostLines', 1);
      }
      cogs = Math.round(cogs * keep * (1 + (effects.get(id)?.materialCostPct ?? 0) / 100));
      bump(id, 'revenueUsdMinor', revenue);
      bump(id, 'profitUsdMinor', revenue - cogs - Math.round(st.platformFeeMinor * keep));
      bump(id, 'paidOrders', 1);
      if (
        ['SHIPPED', 'DELIVERED', 'COMPLETED'].includes(o.status as string) ||
        o.shippingStatus === 'DELIVERED'
      )
        bump(id, 'fulfilledOrders', 1);
    }
    for (const d of products.docs) {
      const x = d.data();
      const id = x.companyId as string;
      if (x.listed === true) bump(id, 'listedProducts', 1);
      if (x.status === 'REJECTED') bump(id, 'rejectedProducts', 1);
      bump(id, 'ratingSum', (x.ratingSum as number) ?? 0);
      bump(id, 'ratingCount', (x.ratingCount as number) ?? 0);
    }
    for (const d of stores.docs)
      if (d.get('status') === 'PUBLISHED') bump(d.id, 'storePublished', 1);
    const planStatus = new Map(
      plans.filter((d) => d.exists).map((d) => [d.id, d.get('status') as string]),
    );
    for (const d of grades.docs) {
      const g = d.data();
      if (g.published !== true) continue;
      const s = g.scores as Record<string, number>;
      for (const k of ['strategy', 'teamwork'] as const) {
        if (typeof s[k] === 'number') {
          bump(g.subjectId as string, `${k}GradeSum`, s[k]);
          bump(g.subjectId as string, `${k}GradeCount`, 1);
        }
      }
    }

    const capital = cfg.initialCapitalMinor || 1;
    const rel = (vals: number[], v: number) => {
      const max = Math.max(0, ...vals);
      return max > 0 ? Math.round((Math.max(0, v) / max) * 1000) / 10 : 0;
    };
    const revenues = companies.map((c) => m[c.id]?.revenueUsdMinor ?? 0);
    const profits = companies.map((c) => m[c.id]?.profitUsdMinor ?? 0);
    const w = this.weights(cfg);
    const rows: Row[] = companies.map((c) => {
      const x = m[c.id] ?? {};
      const avg = (k: string) =>
        x[`${k}GradeCount`] ? (x[`${k}GradeSum`]! / x[`${k}GradeCount`]!) * 10 : null;
      const plan =
        planStatus.get(c.id) === 'APPROVED' ? 100 : planStatus.get(c.id) === 'SUBMITTED' ? 50 : 0;
      const strategyGrade = avg('strategy');
      const rating = x.ratingCount ? x.ratingSum! / x.ratingCount : null;
      const scores: Partial<Record<LeaderboardCriterion, number | null>> = {
        revenue: rel(revenues, x.revenueUsdMinor ?? 0),
        profit: rel(profits, x.profitUsdMinor ?? 0),
        capitalEfficiency: rel(
          profits.map((v) => v / capital),
          (x.profitUsdMinor ?? 0) / capital,
        ),
        marketing: Math.min(
          100,
          (x.storePublished ? 30 : 0) +
            Math.min(10, x.listedProducts ?? 0) * 5 +
            Math.min(10, x.ratingCount ?? 0) * 2,
        ),
        serviceQuality: x.paidOrders
          ? Math.round(((rating ?? 4) / 5) * 60 + ((x.fulfilledOrders ?? 0) / x.paidOrders) * 40)
          : null,
        compliance: Math.max(
          0,
          100 - 15 * (x.rejectedProducts ?? 0) - 10 * (x.sellerCancellations ?? 0),
        ),
        strategy: strategyGrade === null ? plan : Math.round((plan + strategyGrade) / 2),
        teamwork: avg('teamwork'),
      };
      let sum = 0;
      let wsum = 0;
      for (const k of LEADERBOARD_CRITERIA) {
        const v = scores[k];
        if (v === null || v === undefined || !w[k]) continue;
        sum += v * w[k];
        wsum += w[k];
      }
      return {
        companyId: c.id,
        companyName: c.name,
        scores,
        metrics: { capitalUsdMinor: capital, revenueUsdMinor: 0, profitUsdMinor: 0, ...x },
        total: wsum ? Math.round((sum / wsum) * 10) / 10 : 0,
        rank: 0,
      };
    });
    rows.sort((a, b) => b.total - a.total || a.companyName.localeCompare(b.companyName));
    rows.forEach((r, i) => (r.rank = i + 1));
    return rows;
  }

  // ---------------------------------------------------------------- activity (EDU13)
  /** Activity overview. Counts are context for the lecturer, never the sole basis for grading (spec 35). */
  async activity(p: AuthenticatedPrincipal, classId: string, days = 14) {
    await this.edu.assert(p, 'students.read', classId);
    const since = new Date(Date.now() - days * 86_400_000);
    const [roster, logs, subs] = await Promise.all([
      this.edu.roster(classId),
      this.db
        .collection('auditLogs')
        .where('classId', '==', classId)
        .where('at', '>=', since)
        .limit(5000)
        .get(),
      this.db.collection('submissions').where('classId', '==', classId).limit(5000).get(),
    ]);
    const actions = new Map<string, number>();
    const last = new Map<string, string>();
    for (const d of logs.docs) {
      const a = d.get('actorUid') as string;
      actions.set(a, (actions.get(a) ?? 0) + 1);
      const at = d.get('at');
      const iso =
        typeof at?.toDate === 'function' ? (at.toDate() as Date).toISOString() : String(at);
      if (!last.has(a) || iso > last.get(a)!) last.set(a, iso);
    }
    const submitted = new Map<string, number>();
    for (const d of subs.docs)
      for (const u of (d.get('contributorUids') as string[] | undefined) ?? [])
        submitted.set(u, (submitted.get(u) ?? 0) + 1);
    return {
      days,
      note: 'Activity counts are context only and are never used as the sole basis for assessment.',
      students: roster.map((r) => ({
        ...r,
        actions: actions.get(r.uid) ?? 0,
        lastActivityAt: last.get(r.uid) ?? null,
        submissions: submitted.get(r.uid) ?? 0,
      })),
    };
  }
}
