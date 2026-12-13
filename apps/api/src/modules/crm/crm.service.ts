import { Injectable, type OnModuleInit } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import { convertViaBase } from '@vgtrade/shared-utils';
import type { CrmStage, CustomerType, ResourceScope } from '@vgtrade/types';
import type { LeadInput } from '@vgtrade/validation';
import { FieldValue } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import { QuotationsService } from '../b2b/quotations.service.js';
import { type RfqDoc, RfqsService } from '../b2b/rfqs.service.js';
import { orderEconomics } from '../commerce/economics.js';
import { CompanyAccess } from '../companies/company-access.js';
import { FxService } from '../marketplace/fx.service.js';
import { leadScore, pipeline, stageForQuotation, stageIndex } from './crm-rules.js';

export interface LeadDoc {
  companyId: string;
  tenantId: string;
  classId: string;
  name: string;
  organisation: string | null;
  type: CustomerType;
  country: string | null;
  interest: string | null;
  source: 'MANUAL' | 'RFQ';
  stage: CrmStage;
  /** Furthest funnel position ever reached (conversion analysis keeps lost leads). */
  reached: number;
  valueUsdMinor: number;
  assigneeUid: string | null;
  nextFollowUpAt: string | null;
  lastActivityAt: string | null;
  lostReason: string | null;
  rfqId: string | null;
  quotationId: string | null;
  syncedStatus: string | null;
  stageHistory: { stage: CrmStage; at: string; by: string; reason?: string }[];
}

const SYSTEM = 'system';
const CLOSED: CrmStage[] = ['WON', 'LOST'];

/**
 * CRM (spec 29). Platform opportunities (RFQs) enter the funnel and move automatically with the
 * real quotation status; students cannot mark them won by hand. Offline contacts are manual leads.
 */
@Injectable()
export class CrmService implements OnModuleInit {
  constructor(
    private readonly companies: CompanyAccess,
    private readonly authz: AuthorizationService,
    private readonly rfqs: RfqsService,
    private readonly quotations: QuotationsService,
    private readonly fx: FxService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.rfqs.onMatched((rfqId, companyIds) => this.fromRfq(rfqId, companyIds));
    this.rfqs.onClosed((rfqId, reason) => this.closeRfq(rfqId, reason));
    this.quotations.onChanged((id) => this.syncQuotation(id));
  }

  private get db() {
    return this.companies.db;
  }

  private ref(id: string) {
    return this.db.collection('leads').doc(id);
  }

  /** Customer data: sales roles and the teaching staff who supervise the company. */
  canRead(p: AuthenticatedPrincipal, scope: ResourceScope) {
    return (
      can(p, 'customers.manage', scope) ||
      can(p, 'quotations.manage', scope) ||
      can(p, 'simulation.manage', scope)
    );
  }

  private async readable(p: AuthenticatedPrincipal, companyId: string) {
    const company = await this.companies.company(companyId);
    const scope = this.companies.scope(company, companyId);
    if (!this.canRead(p, scope)) throw Forbidden('Missing permission customers.manage');
    return { company, scope };
  }

  private async writable(p: AuthenticatedPrincipal, companyId: string) {
    const company = await this.companies.company(companyId);
    const scope = this.companies.scope(company, companyId);
    this.authz.assert(p, 'customers.manage', scope);
    await this.companies.writableClass(company.classId);
    return { company, scope };
  }

  private async lead(id: string) {
    const snap = await this.ref(id).get();
    if (!snap.exists) throw NotFound('Lead');
    return withId(snap.id, snap.data() as LeadDoc);
  }

  private async assertMember(companyId: string, uid: string) {
    const m = await this.db
      .collection('memberships')
      .where('companyId', '==', companyId)
      .where('scopeType', '==', 'COMPANY')
      .where('status', '==', 'ACTIVE')
      .get();
    if (!m.docs.some((d) => d.get('userId') === uid))
      throw Invalid('The assignee must be a member of this company');
  }

  private async leadsOf(companyId: string) {
    const snap = await this.db
      .collection('leads')
      .where('companyId', '==', companyId)
      .limit(2000)
      .get();
    const today = new Date().toISOString().slice(0, 10);
    return snap.docs
      .map((d) => withId(d.id, d.data() as LeadDoc))
      .map((l) => ({
        ...l,
        score: leadScore(l),
        overdue: !!l.nextFollowUpAt && l.nextFollowUpAt < today && !CLOSED.includes(l.stage),
      }));
  }

  /** Figures for the company dashboard (the caller has checked canRead). */
  async summary(companyId: string) {
    const leads = await this.leadsOf(companyId);
    return { ...pipeline(leads), overdue: leads.filter((l) => l.overdue).length };
  }

  // ------------------------------------------------------------------ read
  async board(p: AuthenticatedPrincipal, companyId: string) {
    const { scope } = await this.readable(p, companyId);
    const leads = await this.leadsOf(companyId);
    return {
      canManage: can(p, 'customers.manage', scope),
      summary: pipeline(leads),
      overdue: leads.filter((l) => l.overdue).length,
      leads: leads.sort((a, b) => b.score - a.score),
      simulated: true,
    };
  }

  async detail(p: AuthenticatedPrincipal, id: string) {
    const l = await this.lead(id);
    await this.readable(p, l.companyId);
    const acts = await this.db.collection('leadActivities').where('leadId', '==', id).get();
    return {
      lead: { ...l, score: leadScore(l) },
      activities: acts.docs
        .map((d) => withId(d.id, d.data() as { at: string }))
        .sort((a, b) => b.at.localeCompare(a.at)),
    };
  }

  /** Customers who actually bought, aggregated from paid orders (no contact data exposed). */
  async customers(p: AuthenticatedPrincipal, companyId: string) {
    await this.readable(p, companyId);
    const snap = await this.db
      .collection('orders')
      .where('companyId', '==', companyId)
      .limit(5000)
      .get();
    const by = new Map<
      string,
      {
        name: string;
        country: string;
        type: string;
        orders: number;
        revenueUsdMinor: number;
        lastOrderAt: string;
      }
    >();
    for (const d of snap.docs) {
      const o = withId(d.id, d.data());
      const e = orderEconomics(o, new Map());
      if (!e) continue;
      const key = o.buyerUid as string;
      const c = by.get(key) ?? {
        name: (o.buyerName as string | null) ?? 'Buyer',
        country: (o.shippingAddress as { country: string }).country,
        type: 'B2C',
        orders: 0,
        revenueUsdMinor: 0,
        lastOrderAt: '',
      };
      c.orders++;
      c.revenueUsdMinor += e.revenue;
      if (String(o.type).startsWith('B2B')) c.type = 'B2B';
      if (String(o.createdAt) > c.lastOrderAt) c.lastOrderAt = String(o.createdAt);
      by.set(key, c);
    }
    return [...by.values()]
      .map((c) => ({ ...c, repeat: c.orders > 1 }))
      .sort((a, b) => b.revenueUsdMinor - a.revenueUsdMinor);
  }

  // ------------------------------------------------------------------ manual work
  async create(p: AuthenticatedPrincipal, companyId: string, input: LeadInput) {
    const { company, scope } = await this.writable(p, companyId);
    if (input.assigneeUid) await this.assertMember(companyId, input.assigneeUid);
    const id = newId('lead');
    const now = new Date().toISOString();
    const doc: LeadDoc = {
      companyId,
      tenantId: company.tenantId,
      classId: company.classId,
      name: input.name,
      organisation: input.organisation ?? null,
      type: input.type,
      country: input.country ?? null,
      interest: input.interest ?? null,
      source: 'MANUAL',
      stage: 'LEAD',
      reached: 0,
      valueUsdMinor: input.valueUsdMinor,
      assigneeUid: input.assigneeUid ?? null,
      nextFollowUpAt: input.nextFollowUpAt ?? null,
      lastActivityAt: now,
      lostReason: null,
      rfqId: null,
      quotationId: null,
      syncedStatus: null,
      stageHistory: [{ stage: 'LEAD', at: now, by: p.uid }],
    };
    await this.ref(id).set({ ...doc, simulated: true, createdBy: p.uid, createdAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'lead.created',
      targetType: 'lead',
      targetId: id,
      scope,
    });
    return withId(id, doc);
  }

  /** Platform opportunities keep their RFQ facts; only who handles them and when is editable. */
  async update(p: AuthenticatedPrincipal, id: string, patch: Partial<LeadInput>) {
    const l = await this.lead(id);
    const { scope } = await this.writable(p, l.companyId);
    if (patch.assigneeUid) await this.assertMember(l.companyId, patch.assigneeUid);
    const allowed = l.rfqId
      ? { assigneeUid: patch.assigneeUid, nextFollowUpAt: patch.nextFollowUpAt, type: patch.type }
      : patch;
    const data = Object.fromEntries(Object.entries(allowed).filter(([, v]) => v !== undefined));
    if (!Object.keys(data).length) throw Invalid('Nothing to update');
    await this.ref(id).update({ ...data, updatedAt: serverNow() });
    await this.audit.log({
      actorUid: p.uid,
      action: 'lead.updated',
      targetType: 'lead',
      targetId: id,
      scope,
      details: { fields: Object.keys(data) },
    });
    return this.detail(p, id);
  }

  async move(p: AuthenticatedPrincipal, id: string, stage: CrmStage, reason?: string) {
    const { scope } = await this.writable(p, (await this.lead(id)).companyId);
    if (stage === 'LOST' && !reason) throw Invalid('Give the reason why the lead was lost');
    await this.db.runTransaction(async (tx) => {
      const l = (await tx.get(this.ref(id))).data() as LeadDoc;
      if (l.stage === stage) throw Conflict(`The lead is already ${stage}`);
      if (l.rfqId) {
        const early: CrmStage[] = ['LEAD', 'QUALIFIED'];
        if (l.quotationId || !early.includes(l.stage))
          throw Conflict('This opportunity follows its quotation on the platform');
        if (![...early, 'LOST'].includes(stage))
          throw Conflict('Send a quotation to move this opportunity further');
      }
      this.setStage(tx, id, l, stage, p.uid, reason);
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'lead.moved',
      targetType: 'lead',
      targetId: id,
      scope,
      details: { stage },
    });
    return this.detail(p, id);
  }

  async addActivity(p: AuthenticatedPrincipal, id: string, input: { type: string; text: string }) {
    const l = await this.lead(id);
    await this.writable(p, l.companyId);
    const at = new Date().toISOString();
    const batch = this.db.batch();
    batch.set(this.db.collection('leadActivities').doc(newId('act')), {
      leadId: id,
      companyId: l.companyId,
      classId: l.classId,
      ...input,
      actorUid: p.uid,
      at,
    });
    batch.update(this.ref(id), { lastActivityAt: at });
    await batch.commit();
    return this.detail(p, id);
  }

  // ------------------------------------------------------------------ automatic pipeline
  private setStage(
    tx: FirebaseFirestore.Transaction,
    id: string,
    l: LeadDoc,
    stage: CrmStage,
    by: string,
    reason?: string,
    extra: Partial<LeadDoc> = {},
  ) {
    const at = new Date().toISOString();
    tx.update(this.ref(id), {
      stage,
      reached: Math.max(l.reached, stageIndex(stage)),
      lostReason: stage === 'LOST' ? (reason ?? null) : null,
      lastActivityAt: at,
      stageHistory: FieldValue.arrayUnion({ stage, at, by, ...(reason ? { reason } : {}) }),
      ...extra,
    });
  }

  private async rfqLead(rfqId: string, companyId: string): Promise<LeadDoc | null> {
    const [rfqSnap, company] = await Promise.all([
      this.db.collection('rfqs').doc(rfqId).get(),
      this.db.collection('companies').doc(companyId).get(),
    ]);
    if (!rfqSnap.exists || !company.exists) return null;
    const r = rfqSnap.data() as RfqDoc;
    const target = r.targetPrice as { amountMinor: number; currency: string } | undefined;
    const value = target
      ? convertViaBase(
          target.amountMinor * r.quantity,
          target.currency,
          'USD',
          (await this.fx.current()).rates,
        )
      : 0;
    return {
      companyId,
      tenantId: company.get('tenantId') as string,
      classId: company.get('classId') as string,
      name: r.buyerDisplay,
      organisation: null,
      type: 'IMPORTER',
      country: r.destinationCountry,
      interest: `${r.quantity} ${r.unit} ${r.productName}`,
      source: 'RFQ',
      stage: 'LEAD',
      reached: 0,
      valueUsdMinor: value ?? 0,
      assigneeUid: null,
      nextFollowUpAt: null,
      lastActivityAt: null,
      lostReason: null,
      rfqId,
      quotationId: null,
      syncedStatus: null,
      stageHistory: [{ stage: 'LEAD', at: new Date().toISOString(), by: SYSTEM }],
    };
  }

  private async fromRfq(rfqId: string, companyIds: string[]) {
    for (const companyId of companyIds) {
      const ref = this.ref(`l_${rfqId}-${companyId}`);
      if ((await ref.get()).exists) continue;
      const doc = await this.rfqLead(rfqId, companyId);
      if (!doc) continue;
      await this.db.runTransaction(async (tx) => {
        if (!(await tx.get(ref)).exists)
          tx.create(ref, { ...doc, simulated: true, createdBy: SYSTEM, createdAt: serverNow() });
      });
    }
  }

  /** Bring the lead in line with the current quotation status (safe to repeat). */
  private async syncQuotation(quotationId: string) {
    const q = await this.db.collection('quotations').doc(quotationId).get();
    if (!q.exists) return;
    const status = q.get('status') as string;
    const stage = stageForQuotation(status);
    if (!stage) return;
    const rfqId = q.get('rfqId') as string;
    const companyId = q.get('companyId') as string;
    await this.fromRfq(rfqId, [companyId]);
    const latest = q.get('latest') as { totalMinor: number; currency: string } | null;
    const value = latest
      ? convertViaBase(latest.totalMinor, latest.currency, 'USD', (await this.fx.current()).rates)
      : null;
    const id = `l_${rfqId}-${companyId}`;
    await this.db.runTransaction(async (tx) => {
      const l = (await tx.get(this.ref(id))).data() as LeadDoc;
      const extra = {
        quotationId,
        syncedStatus: status,
        ...(value !== null ? { valueUsdMinor: value } : {}),
      };
      if (l.stage === stage) tx.update(this.ref(id), extra);
      else this.setStage(tx, id, l, stage, SYSTEM, stage === 'LOST' ? status : undefined, extra);
    });
    if (status === 'ACCEPTED') await this.closeRfq(rfqId, 'NOT_SELECTED');
  }

  /** The request is over: every opportunity of it that was not won is lost. */
  private async closeRfq(rfqId: string, reason: string) {
    const snap = await this.db.collection('leads').where('rfqId', '==', rfqId).get();
    for (const d of snap.docs)
      await this.db.runTransaction(async (tx) => {
        const l = (await tx.get(d.ref)).data() as LeadDoc;
        if (!CLOSED.includes(l.stage)) this.setStage(tx, d.id, l, 'LOST', SYSTEM, reason);
      });
  }
}
