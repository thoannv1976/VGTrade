import { Injectable } from '@nestjs/common';
import { can } from '@vgtrade/permissions';
import { PRODUCT_LISTED_STATUSES } from '@vgtrade/types';
import { AggregateField } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Forbidden, Invalid, NotFound } from '../../common/errors.js';
import { chunk, serverNow, withId } from '../../common/firestore.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationsService } from '../b2b/notifications.service.js';
import { type CompanyDoc, CompanyAccess } from '../companies/company-access.js';
import { ProductsService } from '../products/products.service.js';

export type ReportAction = 'DISMISS' | 'REMOVE_MESSAGE' | 'BLOCK_CONVERSATION' | 'SUSPEND_PRODUCT';

interface ReportDoc {
  type: 'MESSAGE' | 'PRODUCT';
  tenantId: string;
  classId: string;
  companyId: string;
  conversationId?: string;
  messageId?: string;
  productId?: string;
  productName?: string;
  reason: string;
  reporterUid: string;
  status: 'OPEN' | 'RESOLVED';
}

export const REMOVED_TEXT = '[removed by a moderator]';

/** Platform administration (spec 40–41): overview, moderation queue, company suspension. */
@Injectable()
export class PlatformService {
  constructor(
    private readonly companies: CompanyAccess,
    private readonly authz: AuthorizationService,
    private readonly products: ProductsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.companies.db;
  }

  /** Figures of the whole platform. Simulated and real GMV are never added together. */
  async dashboard(p: AuthenticatedPrincipal) {
    if (!can(p, 'platform.manage', {}) && !can(p, 'finance.platform', {})) throw Forbidden();
    const db = this.db;
    const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;
    const members = db.collection('memberships').where('status', '==', 'ACTIVE');
    const gmv = async (mode: string) => {
      const r = await db
        .collection('orders')
        .where('mode', '==', mode)
        .where('paymentStatus', '==', 'PAID')
        .aggregate({
          orders: AggregateField.count(),
          usdMinor: AggregateField.sum('settlement.subtotalMinor'),
        })
        .get();
      return r.data();
    };
    const month = new Date().toISOString().slice(0, 7);
    const [
      universities,
      classes,
      lecturers,
      students,
      simulatedCompanies,
      verifiedCompanies,
      suspendedCompanies,
      listedProducts,
      pendingProducts,
      rfqs,
      openReports,
      training,
      live,
      ai,
      markets,
    ] = await Promise.all([
      count(db.collection('universities')),
      count(db.collection('classes').where('status', '==', 'ACTIVE')),
      count(members.where('roles', 'array-contains', 'LECTURER')),
      count(members.where('roles', 'array-contains', 'STUDENT').where('scopeType', '==', 'CLASS')),
      count(db.collection('companies').where('verificationStatus', '==', 'SIMULATED')),
      count(db.collection('companies').where('verificationStatus', '==', 'VERIFIED')),
      count(db.collection('companies').where('status', '==', 'SUSPENDED')),
      count(db.collection('products').where('listed', '==', true)),
      count(db.collection('products').where('status', 'in', ['SUBMITTED', 'UNDER_REVIEW'])),
      count(db.collection('rfqs')),
      count(db.collection('reports').where('status', '==', 'OPEN')),
      gmv('TRAINING'),
      gmv('LIVE'),
      db
        .collection('aiUsage')
        .where('month', '==', month)
        .aggregate({
          requests: AggregateField.sum('requests'),
          tokens: AggregateField.sum('tokens'),
        })
        .get(),
      count(db.collection('markets').where('active', '==', true)),
    ]);
    return {
      asOf: new Date().toISOString(),
      universities,
      classes,
      /** Memberships, i.e. a person teaching or studying in two classes counts twice. */
      lecturerSeats: lecturers,
      studentSeats: students,
      companies: {
        simulated: simulatedCompanies,
        verified: verifiedCompanies,
        suspended: suspendedCompanies,
      },
      products: { listed: listedProducts, pendingReview: pendingProducts },
      markets,
      rfqs,
      openReports,
      gmv: {
        currency: 'USD',
        simulatedMinor: training.usdMinor,
        simulatedOrders: training.orders,
        realMinor: live.usdMinor,
        realOrders: live.orders,
      },
      ai: { month, requests: ai.data().requests, tokens: ai.data().tokens },
    };
  }

  // ------------------------------------------------------------------ companies
  async listCompanies(p: AuthenticatedPrincipal, f: { status?: string; q?: string }) {
    this.authz.assert(p, 'platform.manage', {});
    let q: FirebaseFirestore.Query = this.db.collection('companies');
    if (f.status) q = q.where('status', '==', f.status);
    const needle = f.q?.toLowerCase();
    const rows = (await q.limit(1000).get()).docs
      .map((d) => withId(d.id, d.data() as CompanyDoc))
      .filter((c) => !needle || c.name.toLowerCase().includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      total: rows.length,
      items: rows.slice(0, 100).map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        verificationStatus: c.verificationStatus,
        industry: c.industry,
        tenantId: c.tenantId,
        classId: c.classId,
        memberCount: c.memberCount,
        statusReason: c.statusReason ?? null,
      })),
    };
  }

  /** Suspension hides every product at once; lifting it restores exactly what was hidden. */
  async setCompanyStatus(
    p: AuthenticatedPrincipal,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
    reason: string,
  ) {
    this.authz.assert(p, 'platform.manage', {});
    const company = await this.companies.company(id);
    const from = status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    const ref = this.db.collection('companies').doc(id);
    await this.db.runTransaction(async (tx) => {
      const cur = (await tx.get(ref)).get('status') as string;
      if (cur !== from) throw Conflict(`Company is ${cur}`);
      tx.update(ref, { status, statusReason: reason, statusChangedAt: serverNow() });
    });
    const products = await this.db.collection('products').where('companyId', '==', id).get();
    const listable = (d: FirebaseFirestore.DocumentSnapshot) =>
      (PRODUCT_LISTED_STATUSES as readonly string[]).includes(d.get('status') as string);
    const affected = products.docs.filter((d) =>
      status === 'SUSPENDED' ? d.get('listed') === true : d.get('hiddenBySuspension') === true,
    );
    for (const part of chunk(affected, 400)) {
      const batch = this.db.batch();
      for (const d of part)
        batch.update(d.ref, {
          listed: status === 'ACTIVE' && listable(d),
          hiddenBySuspension: status === 'SUSPENDED',
        });
      await batch.commit();
    }
    await this.notifications.notify({
      companyId: id,
      type: 'COMPANY_STATUS',
      title: `${company.name}: ${status} – ${reason}`,
      link: `/seller/companies/${id}`,
    });
    await this.audit.log({
      actorUid: p.uid,
      action: status === 'SUSPENDED' ? 'company.suspended' : 'company.reinstated',
      targetType: 'company',
      targetId: id,
      scope: this.companies.scope(company, id),
      details: { reason, products: affected.length },
    });
    return { id, status, products: affected.length };
  }

  // ------------------------------------------------------------------ moderation
  /** Any signed-in user can report a listed product once. */
  async reportProduct(p: AuthenticatedPrincipal, productId: string, reason: string) {
    const d = await this.db.collection('products').doc(productId).get();
    if (!d.exists || d.get('listed') !== true) throw NotFound('Product');
    const ref = this.db.collection('reports').doc(`p_${productId}-${p.uid}`);
    await this.db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      if (cur.exists && cur.get('status') === 'OPEN')
        throw Conflict('You have already reported this product');
      tx.set(ref, {
        type: 'PRODUCT',
        productId,
        productName: (d.get('name') as { en: string }).en,
        companyId: d.get('companyId') as string,
        tenantId: d.get('tenantId') as string,
        classId: d.get('classId') as string,
        reason,
        reporterUid: p.uid,
        status: 'OPEN',
        createdAt: serverNow(),
      });
    });
    return { ok: true };
  }

  private canModerate(p: AuthenticatedPrincipal, r: ReportDoc) {
    return (
      can(p, 'products.moderate', {}) ||
      can(p, 'class.manage', { tenantId: r.tenantId, classId: r.classId, mode: 'TRAINING' })
    );
  }

  /** Platform moderators see every report; lecturers the reports of their class. */
  async reports(p: AuthenticatedPrincipal, f: { classId?: string; status: 'OPEN' | 'RESOLVED' }) {
    let q: FirebaseFirestore.Query = this.db.collection('reports').where('status', '==', f.status);
    if (f.classId) {
      const cls = await this.db.collection('classes').doc(f.classId).get();
      if (!cls.exists) throw NotFound('Class');
      const tenantId = cls.get('tenantId') as string;
      if (!can(p, 'products.moderate', {}))
        this.authz.assert(p, 'class.manage', {
          tenantId,
          classId: f.classId,
          mode: 'TRAINING',
        });
      q = q.where('classId', '==', f.classId);
    } else this.authz.assert(p, 'products.moderate', {});
    const rows = (await q.orderBy('createdAt', 'desc').limit(100).get()).docs.map((d) =>
      withId(d.id, d.data() as ReportDoc),
    );
    return Promise.all(
      rows.map(async ({ reporterUid: _r, ...r }) => {
        if (r.type !== 'MESSAGE') return { ...r, text: null };
        const m = await this.db
          .collection('conversations')
          .doc(r.conversationId!)
          .collection('messages')
          .doc(r.messageId!)
          .get();
        return { ...r, text: (m.get('text') as string | undefined) ?? null };
      }),
    );
  }

  async resolve(p: AuthenticatedPrincipal, id: string, action: ReportAction, note: string) {
    const ref = this.db.collection('reports').doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw NotFound('Report');
    const r = snap.data() as ReportDoc;
    if (!this.canModerate(p, r)) throw NotFound('Report');
    if (r.status !== 'OPEN') throw Conflict('This report has already been handled');
    if (
      r.type === 'MESSAGE'
        ? action === 'SUSPEND_PRODUCT'
        : !['DISMISS', 'SUSPEND_PRODUCT'].includes(action)
    )
      throw Invalid(`${action} does not apply to this report`);
    let evidence: string | null = null;
    if (action === 'SUSPEND_PRODUCT') {
      // product workflow with its own permission check and audit entry
      await this.products.suspend(p, r.productId!, note);
    } else if (r.type === 'MESSAGE' && action !== 'DISMISS') {
      const conv = this.db.collection('conversations').doc(r.conversationId!);
      if (action === 'BLOCK_CONVERSATION')
        await conv.update({ blocked: true, blockedBy: 'moderator' });
      else {
        const msg = conv.collection('messages').doc(r.messageId!);
        evidence = ((await msg.get()).get('text') as string | undefined) ?? null;
        await msg.update({ text: REMOVED_TEXT, removed: true });
      }
    }
    await ref.update({
      status: 'RESOLVED',
      resolution: action,
      resolutionNote: note,
      ...(evidence !== null ? { originalText: evidence } : {}),
      resolvedBy: p.uid,
      resolvedAt: serverNow(),
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'report.resolved',
      targetType: 'report',
      targetId: id,
      scope: { tenantId: r.tenantId, classId: r.classId, companyId: r.companyId },
      details: { resolution: action, note },
    });
    return { id, status: 'RESOLVED', resolution: action };
  }

  /** Products across all classes for the platform moderation queue. */
  async productQueue(p: AuthenticatedPrincipal, status: string) {
    this.authz.assert(p, 'products.moderate', {});
    const snap = await this.db
      .collection('products')
      .where('status', '==', status)
      .limit(200)
      .get();
    const names = new Map<string, string>();
    for (const part of chunk([...new Set(snap.docs.map((d) => d.get('companyId') as string))], 100))
      for (const c of await this.db.getAll(
        ...part.map((x) => this.db.collection('companies').doc(x)),
      ))
        names.set(c.id, (c.get('name') as string | undefined) ?? '');
    return snap.docs.map((d) => ({
      id: d.id,
      sku: d.get('sku') as string,
      name: d.get('name') as { en: string; vi?: string },
      status: d.get('status') as string,
      companyId: d.get('companyId') as string,
      companyName: names.get(d.get('companyId') as string) ?? '',
      reviewComment: (d.get('reviewComment') as string | null | undefined) ?? null,
    }));
  }
}
